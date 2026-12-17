import { FastifyInstance } from 'fastify';
import { config } from './config';
import { logger } from './logger';
import { chamar, cabecalhoDaChave, requisicaoPermitida, sistemas } from './sistemas';
import { enviar } from './routes/telegram';
import { horaEmBrasilia } from './avisoPromocoes';
import { diaDaSemanaEmBrasilia } from './radarMercado';
import { provedorAtivo } from './assistant/provedores';
import { instagramConfigurado } from './integracoes/instagram';
import {
  Midia, Post, criarPostDoDia, guardarMidia, mudarLegendaDoPostDoDia, postsDoDia, problemaDeProporcao, quandoPorExtenso, quandoTrocar, cancelarAgendado,
} from './postagens';

/**
 * POST DO DIA NO INSTAGRAM (v1.15.0).
 *
 * Todo dia (POST_DIA_DIAS) o Gerente escolhe um produto e prepara o post sozinho:
 * 1. Fila: os anuncios que mais venderam nos ultimos 30 dias (lista da aba Videos do ml-analytics), tirando os que ja
 *    sairam nos ultimos POST_DIA_REPETIR_DIAS dias e os pausados no ML (sem estoque).
 * 2. Midia: o video da aba Videos quando ele foi APROVADO ou marcado publicado (vira reels); senao, ate POST_DIA_FOTOS
 *    fotos do anuncio em carrossel.
 * 3. Legenda: a IA escreve a partir do titulo e dos beneficios do anuncio (sem preco, que muda e difere entre site e ML);
 *    no fim vao a chamada fixa (POST_DIA_CHAMADA) e as hashtags fixas. Sem IA, uma legenda simples com os beneficios.
 * 4. Modo (POST_DIA_MODO):
 *    - veto (padrao): previa as POST_DIA_HORA_PREVIA h ja AGENDADA para POST_DIA_HORA h; sai sozinho, a menos que o dono
 *      toque em Cancelar ou Trocar produto.
 *    - aprovar: a previa tem Agendar; sem toque, nao sai.
 *    - automatico: sem previa; o dono recebe so o link depois.
 *
 * Leitura no ml-analytics (GET), escrita so no Instagram, pelo mesmo caminho dos posts manuais (postagens.ts).
 */

export interface LinhaDaFila {
  itemId: string;
  titulo: string;
  unidades30: number;
  video?: { situacao?: string } | null;
}

interface Ficha {
  itemId: string;
  titulo: string;
  tituloSugerido?: string;
  status: string | null;
  fotos: string[];
  beneficiosSugeridos: string[];
  permalink?: string | null;
}

const ATIVOS = new Set(['agendado', 'rascunho', 'publicando', 'publicado']);

/** Dia (AAAA-MM-DD, Brasilia) de um ISO. */
const diaDe = (iso: string) => horaEmBrasilia(new Date(iso)).dia;

/**
 * Ordem da fila: mais vendidos primeiro, sem os que sairam (ou estao para sair) nos ultimos N dias e sem os que ja
 * foram tentados hoje (cancelados ou trocados). Pura, exportada para teste.
 */
export function ordenarFila(linhas: LinhaDaFila[], historico: Post[], agora: Date, repetirDias: number): LinhaDaFila[] {
  const hoje = horaEmBrasilia(agora).dia;
  const limite = agora.getTime() - repetirDias * 86400000;
  const fora = new Set<string>();
  for (const p of historico) {
    const id = p.automatico?.itemId;
    if (!id) continue;
    const quando = Date.parse(p.publicadoEm || p.quando || p.criadoEm);
    if (ATIVOS.has(p.estado) && quando >= limite) fora.add(id);
    if (diaDe(p.criadoEm) === hoje) fora.add(id);
  }
  const vistos = new Set<string>();
  return linhas
    .filter((l) => l.itemId && !fora.has(l.itemId) && !vistos.has(l.itemId) && vistos.add(l.itemId))
    .sort((a, b) => (b.unidades30 || 0) - (a.unidades30 || 0));
}

/** Ja tem post do dia criado hoje (qualquer estado, ate cancelado)? Pura. */
export function jaFezHoje(historico: Post[], agora: Date): boolean {
  const hoje = horaEmBrasilia(agora).dia;
  return historico.some((p) => p.automatico && diaDe(p.criadoEm) === hoje);
}

/** Largura e altura de um JPEG (le os marcadores SOF). Pura, exportada para teste. */
export function tamanhoDoJpeg(b: Buffer): { largura: number; altura: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marca = b[i + 1];
    if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) { i += 2; continue; }
    const tam = b.readUInt16BE(i + 2);
    if ((marca >= 0xc0 && marca <= 0xcf) && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
      return { altura: b.readUInt16BE(i + 5), largura: b.readUInt16BE(i + 7) };
    }
    i += 2 + tam;
  }
  return null;
}

/** Junta legenda da IA + chamada fixa + hashtags, sem passar de 30 hashtags nem 2200 caracteres. Pura. */
export function montarLegenda(corpo: string, chamada: string, hashtagsFixas: string): string {
  const fixas = hashtagsFixas.split(/\s+/).filter((h) => /^#\S+$/.test(h));
  const texto = corpo.trim();
  const daIa = texto.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const todas = [...new Set([...daIa, ...fixas].map((h) => h.toLowerCase()))].slice(0, 30);
  const semTags = texto.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return [semTags, chamada.trim(), todas.join(' ')].filter(Boolean).join('\n\n').slice(0, 2200);
}

/** Legenda sem IA: titulo + beneficios. Pura. */
export function legendaSimples(f: Pick<Ficha, 'titulo' | 'beneficiosSugeridos'>): string {
  const ben = (f.beneficiosSugeridos ?? []).filter(Boolean).slice(0, 4).map((b) => `✔️ ${b}`);
  return [f.titulo, ...(ben.length ? ['', ...ben] : [])].join('\n');
}

async function escreverLegenda(f: Ficha): Promise<{ texto: string; porIa: boolean }> {
  const provedor = provedorAtivo();
  if (!provedor.configurado()) return { texto: legendaSimples(f), porIa: false };
  try {
    const modelo = await provedor.resolverModelo();
    const sistema = 'Voce escreve legendas de Instagram para a MCS, loja brasileira de produtos importados (utilidades, casa, pet, carro). ' +
      'Responda SO com a legenda, em portugues do Brasil, sem aspas e sem comentarios. Formato: uma frase de abertura que prenda (dor ou ' +
      'desejo do cliente), linha em branco, 2 a 4 beneficios curtos com um emoji cada, linha em branco, uma frase chamando para comprar, e ' +
      'ate 5 hashtags do nicho no fim. Ate 600 caracteres. NAO cite preco, desconto, frete ou prazo. NAO invente caracteristica que nao ' +
      'esteja nos dados. Nao escreva telefone nem site (a loja acrescenta).';
    const pedido = `Produto: ${f.titulo}\nBeneficios e dados do anuncio:\n${(f.beneficiosSugeridos ?? []).map((b) => `- ${b}`).join('\n') || '- (sem dados extras)'}`;
    const r = await provedor.conversar([provedor.mensagemDoUsuario(pedido)], modelo, sistema, []);
    const texto = r.texto.trim();
    if (texto.length < 20) throw new Error('resposta vazia');
    return { texto, porIa: true };
  } catch (err: any) {
    logger.warn('[POST DO DIA] IA da legenda falhou, usando legenda simples:', err?.message || err);
    return { texto: legendaSimples(f), porIa: false };
  }
}

/** GET binario no ml-analytics (o video da aba Videos), pela mesma trava de leitura. */
async function baixarDoAnalytics(caminho: string): Promise<Buffer> {
  if (!requisicaoPermitida('analytics', 'GET', caminho)) throw new Error(`Bloqueado pela trava de leitura: GET ${caminho}`);
  const s = sistemas().analytics;
  if (!s.baseUrl) throw new Error('ml-analytics nao configurado no Gerente.');
  const res = await fetch(`${s.baseUrl}${caminho}`, { headers: cabecalhoDaChave(s), signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`ml-analytics respondeu HTTP ${res.status} ao baixar o video.`);
  return Buffer.from(await res.arrayBuffer());
}

/** Foto do anuncio do ML em JPEG (o ML serve .jpg trocando a extensao de .webp). */
async function baixarFotoDoMl(url: string): Promise<Buffer | null> {
  const tentativas = [url.replace(/\.webp(\?.*)?$/i, '.jpg'), url];
  for (const u of [...new Set(tentativas)]) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) continue;
      const b = Buffer.from(await res.arrayBuffer());
      if (b[0] === 0xff && b[1] === 0xd8) return b;
    } catch {
      /* tenta a proxima */
    }
  }
  return null;
}

export interface Preparado {
  linha: LinhaDaFila;
  ficha: Ficha;
  midias: Midia[];
  legenda: string;
  porIa: boolean;
}

/** Monta midia + legenda de um produto. null = nao serve hoje (pausado, sem foto boa). */
async function montarProduto(chat: string, linha: LinhaDaFila): Promise<Preparado | { pulado: string }> {
  const ficha: Ficha = await chamar('analytics', `/api/videos/${encodeURIComponent(linha.itemId)}/ficha`, { timeoutMs: 30000 });
  if (ficha.status && ficha.status !== 'active') return { pulado: `anuncio ${ficha.status} no ML` };
  const midias: Midia[] = [];
  const situacao = linha.video?.situacao;
  if (situacao === 'aprovado' || situacao === 'publicado') {
    try {
      const bytes = await baixarDoAnalytics(`/api/videos/${encodeURIComponent(linha.itemId)}/arquivo`);
      midias.push(await guardarMidia(chat, bytes, 'video', 1080, 1920));
    } catch (err: any) {
      logger.warn(`[POST DO DIA] Video de ${linha.itemId} nao baixou, vai com fotos:`, err?.message || err);
    }
  }
  if (!midias.length) {
    const max = Math.min(10, Math.max(1, Math.trunc(config.postDiaFotos)));
    for (const url of ficha.fotos ?? []) {
      if (midias.length >= max) break;
      const b = await baixarFotoDoMl(url);
      if (!b) continue;
      const t = tamanhoDoJpeg(b);
      if (!t || problemaDeProporcao({ tipo: 'foto', largura: t.largura, altura: t.altura }, 'feed')) continue;
      midias.push(await guardarMidia(chat, b, 'foto', t.largura, t.altura));
    }
  }
  if (!midias.length) return { pulado: 'sem foto em JPEG com proporcao aceita pelo Instagram' };
  const { texto, porIa } = await escreverLegenda(ficha);
  return { linha, ficha, midias, legenda: montarLegenda(texto, config.postDiaChamada, config.postDiaHashtags), porIa };
}

async function fila(agora: Date): Promise<LinhaDaFila[]> {
  const r = await chamar('analytics', '/api/videos?limite=40', { timeoutMs: 30000 });
  const linhas: LinhaDaFila[] = Array.isArray(r?.anuncios) ? r.anuncios : [];
  return ordenarFila(linhas.filter((l) => (l.unidades30 || 0) > 0), await postsDoDia(), agora, config.postDiaRepetirDias);
}

/** Horario do post de hoje (Brasilia, -03:00). */
function horarioDeHoje(agora: Date): Date {
  const { dia } = horaEmBrasilia(agora);
  return new Date(`${dia}T${String(config.postDiaHora).padStart(2, '0')}:00:00-03:00`);
}

const chatDoDono = () => config.telegramChatIds[0] ?? '';

/**
 * Escolhe e prepara o post. `itemId` forca um produto. `quando` padrao: hoje no POST_DIA_HORA (ou daqui a 10 min se ja passou).
 */
export async function prepararPostDoDia(opcoes: { itemId?: string; quando?: Date; agora?: Date } = {}): Promise<Record<string, unknown>> {
  if (!instagramConfigurado()) return { erro: 'Instagram nao ligado no Gerente (falta INSTAGRAM_TOKEN).' };
  const chat = chatDoDono();
  if (!chat) return { erro: 'Falta TELEGRAM_CHAT_IDS.' };
  const agora = opcoes.agora ?? new Date();
  let quando = opcoes.quando ?? horarioDeHoje(agora);
  if (quando.getTime() < agora.getTime() + 5 * 60000) quando = new Date(agora.getTime() + 10 * 60000);

  let candidatos: LinhaDaFila[];
  if (opcoes.itemId) {
    const id = opcoes.itemId.trim().toUpperCase();
    if (!/^[A-Z]{3}\d+$/.test(id)) return { erro: 'Id de anuncio invalido (ex.: MLB1234567890).' };
    candidatos = [{ itemId: id, titulo: id, unidades30: 0 }];
    try {
      const r = await chamar('analytics', `/api/videos/${id}`, { timeoutMs: 15000 });
      if (r) candidatos[0].video = r;
    } catch { /* sem video */ }
  } else {
    candidatos = (await fila(agora)).slice(0, 6);
  }
  if (!candidatos.length) return { erro: `Nenhum produto disponivel: todos os mais vendidos ja sairam nos ultimos ${config.postDiaRepetirDias} dias.` };

  const pulados: string[] = [];
  for (const linha of candidatos) {
    let r: Preparado | { pulado: string };
    try {
      r = await montarProduto(chat, linha);
    } catch (err: any) {
      r = { pulado: err?.message || String(err) };
    }
    if ('pulado' in r) {
      pulados.push(`${linha.titulo}: ${r.pulado}`);
      continue;
    }
    const post = await criarPostDoDia(chat, r.midias, r.legenda, quando, {
      itemId: linha.itemId, titulo: r.ficha.titulo || linha.titulo, modo: config.postDiaModo,
    });
    logger.info(`[POST DO DIA] ${post.id} ${linha.itemId} (${r.midias.length} midia(s), legenda ${r.porIa ? 'IA' : 'simples'}) para ${quandoPorExtenso(post.quando!)}`);
    return {
      preparado: true, id: post.id, produto: post.automatico!.titulo, itemId: linha.itemId, quando: quandoPorExtenso(post.quando!),
      tipo: r.midias[0].tipo === 'video' ? 'reels' : r.midias.length > 1 ? `carrossel com ${r.midias.length}` : 'foto', modo: config.postDiaModo,
      legendaPorIa: r.porIa, pulados,
      observacao: config.postDiaModo === 'automatico' ? 'Sem previa (modo automatico).' : 'A previa ja esta no chat.',
    };
  }
  return { erro: 'Nenhum dos produtos da fila serviu hoje.', pulados };
}

/** Botao Trocar: prepara outro produto para o mesmo horario. */
async function trocar(post: Post): Promise<void> {
  const r = await prepararPostDoDia({ quando: post.quando ? new Date(post.quando) : undefined });
  if (r.erro) await enviar(post.chat, `Nao achei outro produto: ${r.erro}${Array.isArray(r.pulados) && r.pulados.length ? `\n${r.pulados.join('\n')}` : ''}`);
}

// ------------------------------------------------------------------------- relogio

let tentouNoDia: string | null = null;

/** Deve preparar agora? Pura, exportada para teste. */
export function devePreparar(agora: Date, historico: Post[], o: { hora: number; horaPrevia: number; modo: string; dias: number[] }, tentouHoje: boolean): boolean {
  if (o.hora < 0 || tentouHoje) return false;
  if (!o.dias.includes(diaDaSemanaEmBrasilia(agora))) return false;
  const { hora } = horaEmBrasilia(agora);
  // automatico prepara 1 h antes (tempo de baixar e da IA); com previa, na hora da previa (nunca depois do post).
  const inicio = o.modo === 'automatico' ? Math.max(0, o.hora - 1) : Math.min(o.horaPrevia, Math.max(0, o.hora - 1));
  if (hora < inicio || hora >= o.hora) return false;
  return !jaFezHoje(historico, agora);
}

async function rodar(agora = new Date()): Promise<void> {
  const dia = horaEmBrasilia(agora).dia;
  const historico = await postsDoDia();
  if (!devePreparar(agora, historico, { hora: config.postDiaHora, horaPrevia: config.postDiaHoraPrevia, modo: config.postDiaModo, dias: config.postDiaDias }, tentouNoDia === dia)) return;
  tentouNoDia = dia;
  const r = await prepararPostDoDia({ agora });
  if (r.erro) {
    logger.warn('[POST DO DIA]', r.erro, JSON.stringify(r.pulados ?? []));
    await enviar(chatDoDono(), `Post do dia: nao consegui preparar hoje. ${r.erro}${Array.isArray(r.pulados) && r.pulados.length ? `\n\n${r.pulados.join('\n')}` : ''}`);
  }
}

export function startPostDoDia(): void {
  quandoTrocar(trocar);
  if (config.postDiaHora < 0) {
    logger.info('[POST DO DIA] Desligado (POST_DIA_HORA=-1).');
    return;
  }
  if (!instagramConfigurado() || !chatDoDono()) {
    logger.info('[POST DO DIA] Desligado (falta INSTAGRAM_TOKEN ou TELEGRAM_CHAT_IDS).');
    return;
  }
  setInterval(() => void rodar().catch((err) => logger.warn('[POST DO DIA]', err?.message || err)), 5 * 60000).unref();
  logger.info(`[POST DO DIA] Ligado: ${config.postDiaHora}h, modo ${config.postDiaModo}, dias ${config.postDiaDias.join(',')}.`);
}

// ------------------------------------------------------------------------- ferramentas e rotas

export async function filaDoPostDoDia(): Promise<Record<string, unknown>> {
  const agora = new Date();
  const proximos = (await fila(agora)).slice(0, 7).map((l) => ({ itemId: l.itemId, titulo: l.titulo, vendas30d: l.unidades30, temVideoAprovado: l.video?.situacao === 'aprovado' || l.video?.situacao === 'publicado' }));
  const historico = (await postsDoDia()).slice(-10).reverse().map((p) => ({
    id: p.id, produto: p.automatico?.titulo, estado: p.estado, quando: p.quando ? quandoPorExtenso(p.quando) : undefined, link: p.link, erro: p.erro,
  }));
  return {
    ligado: config.postDiaHora >= 0 && instagramConfigurado(),
    horario: `${config.postDiaHora}h`, previa: config.postDiaModo === 'automatico' ? 'sem previa' : `${config.postDiaHoraPrevia}h`, modo: config.postDiaModo,
    dias: config.postDiaDias, naoRepeteEmDias: config.postDiaRepetirDias, proximos, historico,
  };
}

export async function cancelarPostDoDia(chatId: string | undefined): Promise<Record<string, unknown>> {
  const alvo = [...await postsDoDia()].reverse().find((p) => p.estado === 'agendado' || p.estado === 'rascunho');
  if (!alvo) return { erro: 'Nao ha post do dia esperando para sair.' };
  return cancelarAgendado(chatId, alvo.id);
}

export { mudarLegendaDoPostDoDia };

export async function postDoDiaRoutes(app: FastifyInstance): Promise<void> {
  /** /debug/post-do-dia?key= mostra horario, modo, os proximos da fila e o historico. Com ?preparar=1 prepara agora. */
  app.get('/debug/post-do-dia', async (req) => {
    const q = (req.query ?? {}) as { preparar?: string; item?: string };
    const saida: Record<string, unknown> = await filaDoPostDoDia().catch((err: any) => ({ erro: err?.message || String(err) }));
    if (q.preparar === '1') saida.preparado = await prepararPostDoDia({ itemId: q.item || undefined });
    return saida;
  });
}
