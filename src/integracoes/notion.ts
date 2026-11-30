import { config } from '../config';

/**
 * NOTION (v1.9.0).
 *
 * Acesso por INTEGRACAO INTERNA do Notion (notion.so/profile/integrations): o dono cria a integracao, copia o
 * segredo (NOTION_TOKEN) e, numa pagina do workspace (ex.: "Gerente MCS"), abre "..." > Conexoes e adiciona a
 * integracao. NOTION_PAGINA = link ou id dessa pagina.
 *
 * O que o Gerente faz la:
 * - LE e BUSCA qualquer pagina que tenha sido compartilhada com a integracao (o Notion so mostra essas).
 * - CRIA notas como subpaginas da pagina do Gerente e ACRESCENTA texto ao fim de uma pagina.
 * - Guarda a MEMORIA DE LONGO PRAZO num banco de dados "Memoria do Gerente" dentro da pagina do Gerente
 *   (criado sozinho no primeiro uso). Cada fato e uma linha; esquecer = arquivar a linha (fica na lixeira do Notion).
 * Nao apaga paginas e nao mexe em nada fora do que foi compartilhado.
 */

const API = 'https://api.notion.com/v1';
export const TITULO_MEMORIA = 'Memória do Gerente';

/** Extrai o id (32 hex) de um link ou id do Notion, com ou sem hifens. Exportado para teste. */
export function idDoNotion(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const limpo = v.trim().split('?')[0].split('#')[0];
  const m = limpo.replace(/-/g, '').match(/([0-9a-f]{32})$/i) ?? limpo.match(/([0-9a-f]{32})/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function notionConfigurado(): boolean {
  return !!config.notionToken && !!idDoNotion(config.notionPagina);
}

export function estadoDoNotion(): { configurado: boolean; falta: string[] } {
  const falta: string[] = [];
  if (!config.notionToken) falta.push('NOTION_TOKEN');
  if (!config.notionPagina) falta.push('NOTION_PAGINA');
  else if (!idDoNotion(config.notionPagina)) falta.push('NOTION_PAGINA invalida (cole o link da pagina)');
  return { configurado: falta.length === 0, falta };
}

export async function notion(metodo: string, caminho: string, corpo?: unknown): Promise<any> {
  if (!config.notionToken) throw new Error('Notion nao configurado (falta NOTION_TOKEN).');
  const res = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${config.notionToken}`,
      'notion-version': config.notionVersion,
      accept: 'application/json',
      ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(config.sistemaTimeoutMs),
  });
  const j: any = await res.json().catch(() => null);
  if (res.status === 401) throw new Error('Notion recusou o NOTION_TOKEN (401). Confira o segredo da integracao.');
  if (res.status === 404 || j?.code === 'object_not_found') {
    throw new Error('Notion: pagina nao encontrada ou nao compartilhada com a integracao. Na pagina, use "..." > Conexoes e adicione a integracao do Gerente.');
  }
  if (!res.ok) throw new Error(`Notion respondeu HTTP ${res.status}: ${j?.message || ''}`.trim());
  return j;
}

// ------------------------------------------------------------------------------- texto

const textoRico = (rt: any[] | undefined): string => (rt ?? []).map((t) => t?.plain_text ?? t?.text?.content ?? '').join('');

/** Titulo de uma pagina ou banco (a propriedade do tipo title, seja qual for o nome). */
export function tituloDe(obj: any): string {
  if (Array.isArray(obj?.title)) return textoRico(obj.title);
  for (const p of Object.values<any>(obj?.properties ?? {})) if (p?.type === 'title') return textoRico(p.title);
  return '';
}

/** Texto em blocos de paragrafo (o Notion limita 2000 caracteres por trecho e 100 blocos por chamada). */
export function blocosDeTexto(texto: string): any[] {
  const blocos: any[] = [];
  for (const linha of String(texto).replace(/\r/g, '').split('\n')) {
    const lista = linha.match(/^\s*[-*•]\s+(.*)$/);
    const conteudo = (lista ? lista[1] : linha).slice(0, 2000);
    const tipo = lista ? 'bulleted_list_item' : 'paragraph';
    blocos.push({ object: 'block', type: tipo, [tipo]: { rich_text: conteudo ? [{ type: 'text', text: { content: conteudo } }] : [] } });
    if (blocos.length >= 100) break;
  }
  return blocos;
}

/** Bloco em uma linha de texto legivel. */
function linhaDoBloco(b: any): string {
  const t = b?.type;
  const dado = b?.[t];
  const texto = textoRico(dado?.rich_text);
  switch (t) {
    case 'heading_1': return `# ${texto}`;
    case 'heading_2': return `## ${texto}`;
    case 'heading_3': return `### ${texto}`;
    case 'bulleted_list_item': return `- ${texto}`;
    case 'numbered_list_item': return `1. ${texto}`;
    case 'to_do': return `[${dado?.checked ? 'x' : ' '}] ${texto}`;
    case 'child_page': return `(subpagina) ${dado?.title ?? ''}`;
    case 'child_database': return `(banco de dados) ${dado?.title ?? ''}`;
    default: return texto;
  }
}

// ----------------------------------------------------------------------------- paginas

export async function buscar(texto: string, max = 10): Promise<Array<{ id: string; tipo: string; titulo: string; editadoEm?: string; link?: string }>> {
  const r = await notion('POST', '/search', { query: texto, page_size: Math.min(20, Math.max(1, max)) });
  return (r?.results ?? []).map((x: any) => ({
    id: x.id, tipo: x.object === 'database' ? 'banco de dados' : 'pagina', titulo: tituloDe(x) || '(sem titulo)', editadoEm: x.last_edited_time, link: x.url,
  }));
}

export async function lerPagina(idOuLink: string, maxChars = 6000): Promise<{ id: string; titulo: string; link?: string; texto: string; cortado: boolean }> {
  const id = idDoNotion(idOuLink);
  if (!id) throw new Error('id ou link do Notion invalido.');
  const pagina = await notion('GET', `/pages/${id}`);
  const linhas: string[] = [];
  let cursor: string | undefined;
  let total = 0;
  do {
    const r = await notion('GET', `/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    for (const b of r?.results ?? []) {
      const l = linhaDoBloco(b);
      linhas.push(l);
      total += l.length + 1;
    }
    cursor = r?.has_more && total < maxChars ? r.next_cursor : undefined;
  } while (cursor);
  const texto = linhas.join('\n');
  return { id, titulo: tituloDe(pagina), link: pagina?.url, texto: texto.slice(0, maxChars), cortado: texto.length > maxChars };
}

export async function criarNota(titulo: string, conteudo: string): Promise<{ id: string; titulo: string; link?: string }> {
  const pai = idDoNotion(config.notionPagina);
  if (!pai) throw new Error('Notion nao configurado (falta NOTION_PAGINA).');
  const t = String(titulo || '').trim().slice(0, 200) || 'Nota do Gerente';
  const r = await notion('POST', '/pages', {
    parent: { page_id: pai },
    properties: { title: { title: [{ type: 'text', text: { content: t } }] } },
    children: blocosDeTexto(conteudo || ''),
  });
  return { id: r.id, titulo: t, link: r.url };
}

export async function acrescentar(idOuLink: string, conteudo: string): Promise<{ id: string; blocos: number }> {
  const id = idDoNotion(idOuLink);
  if (!id) throw new Error('id ou link do Notion invalido.');
  const blocos = blocosDeTexto(conteudo);
  if (!blocos.length) throw new Error('Nada para acrescentar.');
  await notion('PATCH', `/blocks/${id}/children`, { children: blocos });
  return { id, blocos: blocos.length };
}

/** Teste do /debug/notion: le a pagina do Gerente. */
export async function testarNotion(): Promise<unknown> {
  const id = idDoNotion(config.notionPagina);
  if (!id) throw new Error('NOTION_PAGINA vazia ou invalida.');
  const p = await notion('GET', `/pages/${id}`);
  return { ok: true, pagina: tituloDe(p), link: p?.url };
}
