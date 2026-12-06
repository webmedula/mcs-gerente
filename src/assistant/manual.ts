import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger';
import type { DefinicaoDeFerramenta } from './ferramentas';

/**
 * v1.11.0: MANUAL DOS SISTEMAS — a base de conhecimento do chat "Perguntar a IA" dos paineis.
 *
 * Fica em manual/*.md na raiz do repositorio (fora do src para ser editado como texto). Cada secao comeca com
 * "## [id] Titulo"; o id e a tela que o menu lateral manda (sistema ou sistema#aba, ex.: analytics#operacao).
 *
 * Para nao pagar o manual inteiro em toda pergunta, entram nas instrucoes so o indice e a secao da tela aberta
 * (mais a secao geral do sistema). O resto o modelo le com a ferramenta manual_ler, quando precisar.
 */

export interface SecaoDoManual {
  id: string;
  titulo: string;
  texto: string;
  arquivo: string;
}

let cache: SecaoDoManual[] | null = null;

/** dist/assistant -> ../../manual; src/assistant (tsx/vitest) -> ../../manual. MANUAL_DIR troca. */
export function pastaDoManual(): string {
  return process.env.MANUAL_DIR || path.resolve(__dirname, '../../manual');
}

export function lerSecoes(markdown: string, arquivo = ''): SecaoDoManual[] {
  const secoes: SecaoDoManual[] = [];
  let atual: SecaoDoManual | null = null;
  for (const linha of markdown.split(/\r?\n/)) {
    const m = /^##\s+\[([a-z0-9#_-]+)\]\s+(.+?)\s*$/i.exec(linha);
    if (m) {
      if (atual) secoes.push(atual);
      atual = { id: m[1].toLowerCase(), titulo: m[2], texto: '', arquivo };
      continue;
    }
    if (atual) atual.texto += linha + '\n';
  }
  if (atual) secoes.push(atual);
  return secoes.map((s) => ({ ...s, texto: s.texto.trim() }));
}

export function carregarManual(forcar = false): SecaoDoManual[] {
  if (cache && !forcar) return cache;
  const pasta = pastaDoManual();
  const secoes: SecaoDoManual[] = [];
  try {
    for (const arq of fs.readdirSync(pasta).filter((f) => f.endsWith('.md')).sort()) {
      secoes.push(...lerSecoes(fs.readFileSync(path.join(pasta, arq), 'utf8'), arq));
    }
  } catch (err: any) {
    logger.warn('[MANUAL] Nao consegui ler o manual em', pasta, '-', err?.message || err);
  }
  cache = secoes;
  return secoes;
}

/** Normaliza o que vem do painel: "analytics#operacao", "#operacao" sem sistema nao vale. */
export function normalizarTela(tela: unknown): string {
  const t = String(tela ?? '').trim().toLowerCase().replace(/[^a-z0-9#_-]/g, '').slice(0, 60);
  return /^[a-z0-9_-]+(#[a-z0-9_-]+)?$/.test(t) ? t : '';
}

/** Secoes que falam da tela aberta: a da aba (se houver) e a geral do sistema. */
export function secoesDaTela(tela: string, secoes = carregarManual()): SecaoDoManual[] {
  const t = normalizarTela(tela);
  if (!t) return [];
  const [sistema] = t.split('#');
  const achadas: SecaoDoManual[] = [];
  const geral = secoes.find((s) => s.id === sistema);
  if (geral) achadas.push(geral);
  if (t !== sistema) {
    const aba = secoes.find((s) => s.id === t);
    if (aba) achadas.push(aba);
  }
  return achadas;
}

export function indiceDoManual(secoes = carregarManual()): string {
  return secoes.map((s) => `- ${s.id}: ${s.titulo}`).join('\n');
}

/** Bloco das instrucoes do chat dos paineis: indice + secao da tela aberta. */
export function manualParaInstrucoes(tela: string, nomeDaTela = ''): string {
  const secoes = carregarManual();
  if (!secoes.length) return '\nMANUAL DOS SISTEMAS: indisponivel agora (pasta manual/ nao encontrada). Explique so o que souber pelas ferramentas.';
  const daTela = secoesDaTela(tela, secoes);
  const partes = [
    '\nMANUAL DOS SISTEMAS (escrito pela MCS; e a fonte para explicar telas, botoes e processos):',
    'Indice (leia uma secao com manual_ler quando a pergunta for de outra tela ou processo):',
    indiceDoManual(secoes),
  ];
  if (tela) {
    partes.push(`\nTELA ABERTA AGORA: ${nomeDaTela || tela} (id ${tela}). "Esta tela", "aqui", "isso" = esta tela.`);
    if (daTela.length) partes.push(...daTela.map((s) => `\n### [${s.id}] ${s.titulo}\n${s.texto}`));
    else partes.push('(O manual ainda nao tem uma secao para esta tela: use o indice e as ferramentas.)');
  }
  return partes.join('\n');
}

export const FERRAMENTA_MANUAL: DefinicaoDeFerramenta = {
  name: 'manual_ler',
  description:
    'Le uma secao do manual dos sistemas da MCS (como funciona cada tela, botao e processo). Use para "como faco ...", ' +
    '"para que serve ...", "o que significa ...". Passe o id do indice (ex.: ocorrencias#devolucoes, analytics#promocoes, ' +
    'glossario) ou uma palavra para procurar no texto.',
  input_schema: {
    type: 'object',
    properties: {
      secao: { type: 'string', description: 'Id da secao (do indice) ou palavra para procurar.' },
    },
    required: ['secao'],
  },
};

export function executarManual(entrada: any): unknown {
  const secoes = carregarManual();
  const pedido = String(entrada?.secao ?? '').trim().toLowerCase();
  if (!pedido) return { erro: 'Informe a secao.', indice: secoes.map((s) => s.id) };
  const exata = secoes.find((s) => s.id === pedido);
  if (exata) return { id: exata.id, titulo: exata.titulo, texto: exata.texto };
  // Procura a palavra no titulo e no texto; devolve ate 3 secoes.
  const termos = pedido.split(/\s+/).filter((p) => p.length > 2);
  const pontuadas = secoes
    .map((s) => {
      const alvo = `${s.id} ${s.titulo} ${s.texto}`.toLowerCase();
      return { s, pontos: termos.reduce((n, t) => n + (alvo.includes(t) ? 1 : 0) + (s.titulo.toLowerCase().includes(t) ? 2 : 0), 0) };
    })
    .filter((x) => x.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, 3);
  if (!pontuadas.length) return { erro: `Nada no manual sobre "${pedido}".`, indice: secoes.map((s) => s.id) };
  return { encontradas: pontuadas.map(({ s }) => ({ id: s.id, titulo: s.titulo, texto: s.texto })) };
}

/** So pra testes. */
export function _limparManual(): void {
  cache = null;
}
