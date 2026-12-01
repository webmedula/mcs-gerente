import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config';
import { logger } from '../logger';
import { idDoNotion, notion, notionConfigurado, TITULO_MEMORIA, tituloDe } from '../integracoes/notion';

/**
 * MEMORIA DE LONGO PRAZO (v1.9.0).
 *
 * A memoria curta (memoria.ts) e o fio da conversa e some em 3 h ou no reinicio. Esta e o que o Gerente deve
 * saber SEMPRE: "o fornecedor X atrasa", "a Bia cuida da Shopee", "meta de dezembro e R$ 300 mil", "prefiro o
 * resumo curto". O dono pede ("lembra que...") ou o Gerente percebe um fato duradouro e guarda.
 *
 * Onde fica:
 * - Com o Notion ligado: banco de dados "Memoria do Gerente" dentro da pagina do Gerente (criado sozinho).
 *   O dono ve, corrige e apaga pelo proprio Notion. Sobrevive a deploy.
 * - Sem Notion: arquivo JSON (MEMORIA_ARQUIVO, padrao data/memoria-longa.json). So sobrevive a deploy se a
 *   pasta for um volume no EasyPanel.
 *
 * Os fatos entram nas instrucoes de toda pergunta (os mais recentes primeiro, ate MEMORIA_LONGA_MAX_CHARS),
 * com cache de 5 min para nao chamar o Notion a cada mensagem.
 */

export interface Fato {
  id: string;
  fato: string;
  categoria?: string;
  em: string;
}

export const CATEGORIAS = ['pessoa', 'fornecedor', 'produto', 'meta', 'preferencia', 'processo', 'outro'] as const;

export function ondeFicaAMemoria(): 'notion' | 'arquivo' {
  return notionConfigurado() ? 'notion' : 'arquivo';
}

// ------------------------------------------------------------------------- arquivo local

async function lerArquivo(): Promise<Fato[]> {
  try {
    const j = JSON.parse(await fs.readFile(config.memoriaArquivo, 'utf8'));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

async function gravarArquivo(fatos: Fato[]): Promise<void> {
  await fs.mkdir(dirname(config.memoriaArquivo), { recursive: true });
  await fs.writeFile(config.memoriaArquivo, JSON.stringify(fatos, null, 2));
}

// ------------------------------------------------------------------------- banco no Notion

let idDoBanco: string | null = null;

/** Acha o banco "Memoria do Gerente" entre os filhos da pagina do Gerente; se nao tiver, cria. */
async function bancoDaMemoria(): Promise<string> {
  if (idDoBanco) return idDoBanco;
  const doConfig = idDoNotion(config.notionMemoriaDb);
  if (doConfig) return (idDoBanco = doConfig);
  const pai = idDoNotion(config.notionPagina)!;
  let cursor: string | undefined;
  do {
    const r = await notion('GET', `/blocks/${pai}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    const achado = (r?.results ?? []).find((b: any) => b.type === 'child_database' && String(b.child_database?.title ?? '').startsWith('Mem'));
    if (achado) return (idDoBanco = achado.id as string);
    cursor = r?.has_more ? r.next_cursor : undefined;
  } while (cursor);
  const novo = await notion('POST', '/databases', {
    parent: { type: 'page_id', page_id: pai },
    title: [{ type: 'text', text: { content: TITULO_MEMORIA } }],
    properties: {
      Fato: { title: {} },
      Categoria: { select: { options: CATEGORIAS.map((c) => ({ name: c })) } },
    },
  });
  logger.info('[MEMORIA] Banco "Memoria do Gerente" criado no Notion.');
  return (idDoBanco = novo.id as string);
}

function fatoDoNotion(p: any): Fato {
  return { id: p.id, fato: tituloDe(p), categoria: p.properties?.Categoria?.select?.name || undefined, em: p.created_time };
}

async function listarNoNotion(): Promise<Fato[]> {
  const banco = await bancoDaMemoria();
  const fatos: Fato[] = [];
  let cursor: string | undefined;
  do {
    const r = await notion('POST', `/databases/${banco}/query`, {
      page_size: 100,
      sorts: [{ timestamp: 'created_time', direction: 'descending' }],
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    for (const p of r?.results ?? []) fatos.push(fatoDoNotion(p));
    cursor = r?.has_more && fatos.length < 500 ? r.next_cursor : undefined;
  } while (cursor);
  return fatos.filter((f) => f.fato);
}

// ------------------------------------------------------------------------- API da memoria

const CACHE_MS = 5 * 60 * 1000;
let cache: { em: number; fatos: Fato[] } | null = null;

/** Todos os fatos, do mais novo para o mais antigo. */
export async function listarFatos(forcar = false): Promise<Fato[]> {
  if (!forcar && cache && Date.now() - cache.em < CACHE_MS) return cache.fatos;
  const fatos = ondeFicaAMemoria() === 'notion'
    ? await listarNoNotion()
    : (await lerArquivo()).sort((a, b) => b.em.localeCompare(a.em));
  cache = { em: Date.now(), fatos };
  return fatos;
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export async function lembrarFato(texto: string, categoria?: string): Promise<{ fato: Fato; jaSabia: boolean; onde: string }> {
  const fato = String(texto ?? '').trim().slice(0, 500);
  if (fato.length < 3) throw new Error('Fato vazio: diga o que devo lembrar.');
  const cat = CATEGORIAS.includes(categoria as any) ? categoria : 'outro';
  const existentes = await listarFatos(true);
  const igual = existentes.find((f) => normalizar(f.fato) === normalizar(fato));
  if (igual) return { fato: igual, jaSabia: true, onde: ondeFicaAMemoria() };

  let novo: Fato;
  if (ondeFicaAMemoria() === 'notion') {
    const banco = await bancoDaMemoria();
    const p = await notion('POST', '/pages', {
      parent: { database_id: banco },
      properties: {
        Fato: { title: [{ type: 'text', text: { content: fato } }] },
        Categoria: { select: { name: cat } },
      },
    });
    novo = fatoDoNotion(p);
    if (!novo.fato) novo.fato = fato;
  } else {
    novo = { id: randomUUID(), fato, categoria: cat, em: new Date().toISOString() };
    await gravarArquivo([novo, ...(await lerArquivo())]);
  }
  cache = null;
  return { fato: novo, jaSabia: false, onde: ondeFicaAMemoria() };
}

/** Esquece o fato pelo id, ou pelo texto quando so um fato bate. Varios batendo: devolve as opcoes. */
export async function esquecerFato(idOuBusca: string): Promise<{ esquecido?: Fato; opcoes?: Fato[]; erro?: string }> {
  const busca = String(idOuBusca ?? '').trim();
  if (!busca) return { erro: 'Diga qual fato esquecer.' };
  const fatos = await listarFatos(true);
  let alvo = fatos.find((f) => f.id === busca || f.id.replace(/-/g, '') === busca.replace(/-/g, ''));
  if (!alvo) {
    const achados = fatos.filter((f) => normalizar(f.fato).includes(normalizar(busca)));
    if (achados.length === 0) return { erro: `Nao tenho nenhum fato com "${busca}".` };
    if (achados.length > 1) return { opcoes: achados.slice(0, 10), erro: 'Mais de um fato bate; diga qual (pelo id).' };
    alvo = achados[0];
  }
  if (ondeFicaAMemoria() === 'notion') await notion('PATCH', `/pages/${alvo.id}`, { archived: true });
  else await gravarArquivo((await lerArquivo()).filter((f) => f.id !== alvo!.id));
  cache = null;
  return { esquecido: alvo };
}

/** Bloco que entra nas instrucoes do modelo. Erro na memoria nao derruba a pergunta. */
export async function memoriaParaInstrucoes(): Promise<string> {
  if (config.memoriaLongaMaxChars <= 0) return '';
  let fatos: Fato[];
  try {
    fatos = await listarFatos();
  } catch (err: any) {
    logger.warn('[MEMORIA] Nao consegui ler a memoria de longo prazo:', err?.message || err);
    return '\nMEMORIA DE LONGO PRAZO: indisponivel agora (falha ao ler). Se o usuario perguntar o que voce lembra, diga isso.';
  }
  if (!fatos.length) return '';
  const linhas: string[] = [];
  let total = 0;
  for (const f of fatos) {
    const l = `- ${f.fato}${f.categoria && f.categoria !== 'outro' ? ` (${f.categoria})` : ''} [desde ${f.em.slice(0, 10)}]`;
    if (total + l.length > config.memoriaLongaMaxChars) break;
    linhas.push(l);
    total += l.length + 1;
  }
  const resto = fatos.length - linhas.length;
  return `\nO QUE VOCE JA SABE (memoria de longo prazo, guardada pelo dono ou por voce; vale mais que suposicao, ` +
    `mas numero da operacao sempre vem das ferramentas):\n${linhas.join('\n')}` +
    (resto > 0 ? `\n(mais ${resto} fato(s) antigo(s): use memoria_listar com busca)` : '');
}

/** So pra testes. */
export function _limparMemoriaLonga(): void {
  cache = null;
  idDoBanco = null;
}
