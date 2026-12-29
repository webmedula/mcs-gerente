import { FastifyInstance } from 'fastify';
import { config } from './config';
import { logger } from './logger';
import { chamar, cabecalhoDaChave, requisicaoPermitida, sistemas } from './sistemas';
import { enviar } from './routes/telegram';
import { horaEmBrasilia } from './avisoPromocoes';
import { diaDaSemanaEmBrasilia } from './radarMercado';
import { provedorAtivo } from './assistant/provedores';
import { instagramConfigurado } from './integracoes/instagram';
import { facebookConfigurado } from './integracoes/facebook';
import { tiktokConfigurado, cofreTiktok, concluirEntradaTiktok, urlDeEntradaTiktok } from './integracoes/tiktok';
import { youtubeConfigurado, cofreYoutube, concluirEntradaYoutube, urlDeEntradaYoutube } from './integracoes/youtube';
import { conferirEstado, novoEstado } from './integracoes/tokensOauth';
import { gerarVideo } from './videoDoPost';
import {
  Midia, NOME_DA_REDE, Post, Rede, cancelarAgendado, criarPostDoDia, guardarMidia, mudarLegendaDoPostDoDia, postsDoDia, quandoPorExtenso, quandoTrocar,
} from './postagens';

/**
 * POST DO DIA (v1.14.0; v1.16.0: produtos do SITE, em video, em 4 redes).
 *
 * Todo dia (POST_DIA_DIAS) o Gerente escolhe um produto do site mcs.ind.br e prepara o post sozinho:
 * 1. Fila: produtos a venda no site (com foto e estoque). Primeiro os que nunca sairam, depois os que sairam ha mais
 *    tempo; nos empates, lancamentos e destaques. Nao repete antes de POST_DIA_REPETIR_DIAS dias.
 * 2. Video vertical: o da aba Videos do ml-analytics quando o anuncio desse produto tem video APROVADO (com narracao);
 *    senao o Gerente monta um com as fotos (as do anuncio do ML, maiores; sem anuncio, as do site), o nome, o preco e o Pix.
 * 3. Legendas: a IA escreve o texto do produto (a partir da descricao do site); o Gerente monta a de cada rede com o
 *    preco, o Pix, o link do produto e as hashtags (Instagram "link na bio"; Facebook e YouTube com o link; TikTok curto).
 * 4. Modo (POST_DIA_MODO): veto (padrao: previa as 9h ja agendada para as 18h, com Trocar/Cancelar), aprovar, automatico.
 * 5. Redes (POST_DIA_REDES): instagram, facebook, tiktok, youtube. So as configuradas entram.
 *
 * Leitura: site (API publica) e ml-analytics (GET). Escrita: so nas redes, pelo relogio de postagens.ts.
 */

export interface ProdutoDoSite {
  codigo: string;
  nome: string;
  resumo?: string;
  descricao?: string;
  imagens: string[];
  preco: number | null;
  precoPix?: number | null;
  compravel?: boolean;
  destaque?: boolean;
  lancamento?: boolean;
  linha?: string;
  disponibilidade?: { faixa?: string };
}

const ATIVOS = new Set(['agendado', 'rascunho', 'publicando', 'publicado']);
const diaDe = (iso: string) => horaEmBrasilia(new Date(iso)).dia;
const idDoPost = (p: Post) => p.automatico?.codigo ?? p.automatico?.itemId;

export function redesAtivas(): Rede[] {
  const ok: Record<Rede, () => boolean> = { instagram: instagramConfigurado, facebook: facebookConfigurado, tiktok: tiktokConfigurado, youtube: youtubeConfigurado };
  return (config.postDiaRedes as Rede[]).filter((r) => ok[r]?.());
}

/** Produto pode ir para o post? Pura. */
export function produtoServe(p: ProdutoDoSite): boolean {
  const faixa = String(p.disponibilidade?.faixa ?? '');
  return !!p.codigo && p.compravel !== false && (p.imagens?.length ?? 0) > 0 && !/esgot|indispon|sem/i.test(faixa);
}

/**
 * Ordem da fila. Fora: os que sairam (ou vao sair) nos ultimos N dias e os ja tentados hoje (cancelados/trocados).
 * Depois: nunca postado primeiro, depois o postado ha mais tempo; empate = lancamento/destaque primeiro. Pura.
 */
export function ordenarFila(produtos: ProdutoDoSite[], historico: Post[], agora: Date, repetirDias: number): ProdutoDoSite[] {
  const hoje = horaEmBrasilia(agora).dia;
  const limite = agora.getTime() - repetirDias * 86400000;
  const fora = new Set<string>();
  const ultimo = new Map<string, number>();
  for (const p of historico) {
    const id = idDoPost(p)?.toUpperCase();
    if (!id) continue;
    const quando = Date.parse(p.publicadoEm || p.quando || p.criadoEm);
    if (ATIVOS.has(p.estado)) {
      if (quando >= limite) fora.add(id);
      ultimo.set(id, Math.max(ultimo.get(id) ?? 0, quando));
    }
    if (diaDe(p.criadoEm) === hoje) fora.add(id);
  }
  const vistos = new Set<string>();
  const peso = (p: ProdutoDoSite) => (p.lancamento ? 2 : 0) + (p.destaque ? 1 : 0);
  return produtos
    .filter((p) => produtoServe(p) && !fora.has(p.codigo.toUpperCase()) && !vistos.has(p.codigo.toUpperCase()) && vistos.add(p.codigo.toUpperCase()))
    .sort((a, b) => (ultimo.get(a.codigo.toUpperCase()) ?? 0) - (ultimo.get(b.codigo.toUpperCase()) ?? 0) || peso(b) - peso(a));
}

export function jaFezHoje(historico: Post[], agora: Date): boolean {
  const hoje = horaEmBrasilia(agora).dia;
  return historico.some((p) => p.automatico && diaDe(p.criadoEm) === hoje);
}

export const reais = (n: number) => `R$ ${n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

/** "R$ 35,99, ou R$ 34,91 no Pix". Pura. */
export function textoDoPreco(p: Pick<ProdutoDoSite, 'preco' | 'precoPix'>, curto = false): string {
  if (!p.preco) return '';
  const pix = p.precoPix && p.precoPix < p.preco ? p.precoPix : null;
  if (curto) return pix ? `${reais(p.preco)}  •  Pix ${reais(pix)}` : reais(p.preco);
  return pix ? `${reais(p.preco)}, ou ${reais(pix)} no Pix` : reais(p.preco);
}

const hashtagsDe = (t: string) => t.match(/#[\p{L}\p{N}_]+/gu) ?? [];
const semHashtags = (t: string) => t.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export interface Legendas {
  legendas: Record<Rede, string>;
  youtubeTitulo: string;
  tags: string[];
}

/** Monta a legenda de cada rede a partir do texto do produto (da IA ou simples). Pura, exportada para teste. */
export function montarLegendas(corpo: string, p: ProdutoDoSite, link: string, o: { chamada: string; hashtags: string }): Legendas {
  const tags = [...new Set([...hashtagsDe(corpo), ...o.hashtags.split(/\s+/).filter((h) => /^#\S+$/.test(h))].map((h) => h.toLowerCase()))].slice(0, 30);
  const texto = semHashtags(corpo);
  const preco = textoDoPreco(p);
  const precoLinha = preco ? `💰 ${preco}` : '';
  const junta = (...partes: string[]) => partes.filter(Boolean).join('\n\n');
  const primeira = texto.split('\n').find((l) => l.trim())?.trim() ?? p.nome;
  const tituloCurto = p.nome.length > 88 ? `${p.nome.slice(0, 85).replace(/\s+\S*$/, '')}…` : p.nome;
  return {
    legendas: {
      instagram: junta(texto, precoLinha, `🛒 ${o.chamada.replace(/mcs\.ind\.br(?! \(link na bio\))/, 'mcs.ind.br (link na bio)')}`, tags.join(' ')).slice(0, 2200),
      facebook: junta(texto, precoLinha, `👉 ${link}`, o.chamada, tags.join(' ')).slice(0, 5000),
      tiktok: [primeira, preco ? `${preco} no site mcs.ind.br 🛒` : 'No site mcs.ind.br 🛒', tags.slice(0, 6).join(' ')].filter(Boolean).join(' ').slice(0, 2200),
      youtube: junta(texto, preco, `Compre: ${link}`, o.chamada, [...tags.slice(0, 8), '#shorts'].join(' ')).slice(0, 5000),
    },
    youtubeTitulo: `${tituloCurto} #Shorts`.slice(0, 100),
    tags: tags.map((t) => t.slice(1)).slice(0, 15),
  };
}

/** Texto sem IA: nome + primeiras linhas de caracteristicas da descricao. Pura. */
export function textoSimples(p: Pick<ProdutoDoSite, 'nome' | 'descricao' | 'resumo'>): string {
  const itens = String(p.descricao ?? '').split('\n').map((l) => l.trim()).filter((l) => /^[-•*✔]/.test(l)).map((l) => l.replace(/^[-•*✔]+\s*/, '')).filter(Boolean).slice(0, 4);
  return [p.nome, ...(itens.length ? ['', ...itens.map((i) => `✔️ ${i}`)] : p.resumo ? ['', p.resumo] : [])].join('\n');
}

async function escreverTexto(p: ProdutoDoSite): Promise<{ texto: string; porIa: boolean }> {
  const provedor = provedorAtivo();
  if (!provedor.configurado()) return { texto: textoSimples(p), porIa: false };
  try {
    const modelo = await provedor.resolverModelo();
    const sistema = 'Voce escreve legendas de redes sociais (Instagram, Facebook, TikTok) para a MCS, loja brasileira de produtos importados. ' +
      'Responda SO com o texto, em portugues do Brasil, sem aspas e sem comentarios. Formato: uma frase de abertura que prenda (dor ou desejo ' +
      'do cliente) com um emoji, linha em branco, 3 ou 4 beneficios curtos, um por linha, cada um comecando com um emoji, e ate 5 hashtags ' +
      'do nicho no fim. Ate 450 caracteres. NAO escreva preco, desconto, frete, prazo, telefone nem site (a loja acrescenta). NAO invente ' +
      'caracteristica que nao esteja nos dados.';
    const pedido = `Produto: ${p.nome}\nDepartamento: ${p.linha ?? '-'}\nDescricao do site:\n${String(p.descricao || p.resumo || '').slice(0, 2500)}`;
    const r = await provedor.conversar([provedor.mensagemDoUsuario(pedido)], modelo, sistema, []);
    const texto = r.texto.trim();
    if (texto.length < 20) throw new Error('resposta vazia');
    return { texto, porIa: true };
  } catch (err: any) {
    logger.warn('[POST DO DIA] IA da legenda falhou, usando texto simples:', err?.message || err);
    return { texto: textoSimples(p), porIa: false };
  }
}

// ------------------------------------------------------------------------- leituras

async function lerJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Site respondeu HTTP ${res.status} em ${url.replace(config.siteBaseUrl, '')}.`);
  return res.json();
}

/** Todos os produtos do catalogo do site (API publica). */
export async function produtosDoSite(): Promise<ProdutoDoSite[]> {
  const todos: ProdutoDoSite[] = [];
  for (let pagina = 1; pagina <= 30; pagina++) {
    const j = await lerJson(`${config.siteBaseUrl}/api/catalogo?porPagina=96&pagina=${pagina}`);
    todos.push(...(Array.isArray(j?.itens) ? j.itens : []));
    if (!j?.paginas || pagina >= j.paginas) break;
  }
  return todos;
}

async function produtoDoSite(codigo: string): Promise<ProdutoDoSite | null> {
  try {
    const j = await lerJson(`${config.siteBaseUrl}/api/produtos/${encodeURIComponent(codigo)}`);
    return j?.produto ?? null;
  } catch {
    return null;
  }
}

const absoluta = (u: string) => (/^https?:\/\//.test(u) ? u : `${config.siteBaseUrl}${u.startsWith('/') ? '' : '/'}${u}`);
export const linkDoProduto = (codigo: string) => `${config.siteBaseUrl}/produto/${encodeURIComponent(codigo)}`;

/** Anuncio do ML de cada codigo (para fotos maiores e o video da aba Videos). Falha do analytics = mapa vazio. */
async function anunciosPorCodigo(): Promise<Map<string, { itemId: string; fotos: string[] }>> {
  const mapa = new Map<string, { itemId: string; fotos: string[] }>();
  try {
    const r = await chamar('analytics', '/api/vitrine-b2b/anuncios', { timeoutMs: 60000 });
    for (const i of Array.isArray(r?.itens) ? r.itens : []) {
      if (i?.sku && i?.itemId && !mapa.has(String(i.sku).toUpperCase())) mapa.set(String(i.sku).toUpperCase(), { itemId: String(i.itemId), fotos: Array.isArray(i.fotos) ? i.fotos : [] });
    }
  } catch (err: any) {
    logger.warn('[POST DO DIA] Sem anuncios do analytics (usa as fotos do site):', err?.message || err);
  }
  return mapa;
}

async function baixar(url: string, cabecalhos: Record<string, string> = {}, ms = 30000): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { headers: cabecalhos, signal: AbortSignal.timeout(ms) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** Video aprovado da aba Videos (GET no analytics, pela trava de leitura). */
async function videoAprovado(itemId: string): Promise<Buffer | null> {
  try {
    const r = await chamar('analytics', `/api/videos/${encodeURIComponent(itemId)}`, { timeoutMs: 15000 });
    if (r?.situacao !== 'aprovado' && r?.situacao !== 'publicado') return null;
    const caminho = `/api/videos/${encodeURIComponent(itemId)}/arquivo`;
    if (!requisicaoPermitida('analytics', 'GET', caminho)) return null;
    const s = sistemas().analytics;
    return await baixar(`${s.baseUrl}${caminho}`, cabecalhoDaChave(s), 120000);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------- preparar

export interface Preparado {
  produto: ProdutoDoSite;
  video: Midia;
  origemDoVideo: 'aba-videos' | 'gerado';
  legendas: Legendas;
  porIa: boolean;
}

async function montarProduto(chat: string, base: ProdutoDoSite, anuncios: Map<string, { itemId: string; fotos: string[] }>): Promise<Preparado | { pulado: string }> {
  const produto = (await produtoDoSite(base.codigo)) ?? base;
  if (!produtoServe(produto)) return { pulado: 'sem estoque, sem foto ou fora de venda no site' };
  const anuncio = anuncios.get(produto.codigo.toUpperCase());
  let bytes = anuncio ? await videoAprovado(anuncio.itemId) : null;
  const origemDoVideo: Preparado['origemDoVideo'] = bytes ? 'aba-videos' : 'gerado';
  if (!bytes) {
    const max = Math.min(8, Math.max(1, Math.trunc(config.postDiaFotos)));
    const urls = (anuncio?.fotos?.length ? anuncio.fotos : produto.imagens.map(absoluta)).slice(0, max);
    const fotos: Buffer[] = [];
    for (const u of urls) { const b = await baixar(u); if (b && b.length > 1000) fotos.push(b); }
    if (!fotos.length && anuncio) for (const u of produto.imagens.slice(0, max).map(absoluta)) { const b = await baixar(u); if (b && b.length > 1000) fotos.push(b); }
    if (!fotos.length) return { pulado: 'nao consegui baixar as fotos' };
    bytes = await gerarVideo({
      nome: produto.nome, preco: textoDoPreco(produto, true), site: config.siteBaseUrl.replace(/^https?:\/\//, ''),
      rodape: ['Envio para todo o Brasil', 'WhatsApp (62) 9338-6776'], fotos,
    });
  }
  const video = await guardarMidia(chat, bytes, 'video', 1080, 1920);
  const { texto, porIa } = await escreverTexto(produto);
  const legendas = montarLegendas(texto, produto, linkDoProduto(produto.codigo), { chamada: config.postDiaChamada, hashtags: config.postDiaHashtags });
  return { produto, video, origemDoVideo, legendas, porIa };
}

function horarioDeHoje(agora: Date): Date {
  const { dia } = horaEmBrasilia(agora);
  return new Date(`${dia}T${String(config.postDiaHora).padStart(2, '0')}:00:00-03:00`);
}

const chatDoDono = () => config.telegramChatIds[0] ?? '';

export async function prepararPostDoDia(opcoes: { codigo?: string; quando?: Date; agora?: Date } = {}): Promise<Record<string, unknown>> {
  const redes = redesAtivas();
  if (!redes.length) return { erro: 'Nenhuma rede ligada no Gerente (Instagram, Facebook, TikTok ou YouTube). Veja /debug/post-do-dia.' };
  const chat = chatDoDono();
  if (!chat) return { erro: 'Falta TELEGRAM_CHAT_IDS.' };
  const agora = opcoes.agora ?? new Date();
  let quando = opcoes.quando ?? horarioDeHoje(agora);
  if (quando.getTime() < agora.getTime() + 5 * 60000) quando = new Date(agora.getTime() + 10 * 60000);

  let candidatos: ProdutoDoSite[];
  if (opcoes.codigo) {
    const p = await produtoDoSite(opcoes.codigo.trim());
    if (!p) return { erro: `Nao achei o produto ${opcoes.codigo} no site.` };
    candidatos = [p];
  } else {
    candidatos = ordenarFila(await produtosDoSite(), await postsDoDia(), agora, config.postDiaRepetirDias).slice(0, 5);
  }
  if (!candidatos.length) return { erro: `Nenhum produto disponivel no site (todos ja sairam nos ultimos ${config.postDiaRepetirDias} dias ou estao sem estoque/foto).` };

  const anuncios = await anunciosPorCodigo();
  const pulados: string[] = [];
  for (const c of candidatos) {
    let r: Preparado | { pulado: string };
    try {
      r = await montarProduto(chat, c, anuncios);
    } catch (err: any) {
      r = { pulado: err?.message || String(err) };
    }
    if ('pulado' in r) { pulados.push(`${c.nome}: ${r.pulado}`); continue; }
    const post = await criarPostDoDia(chat, [r.video], r.legendas.legendas.instagram, quando, {
      codigo: r.produto.codigo, titulo: r.produto.nome, modo: config.postDiaModo, redes,
      legendas: r.legendas.legendas, youtubeTitulo: r.legendas.youtubeTitulo, tags: r.legendas.tags,
    });
    logger.info(`[POST DO DIA] ${post.id} ${r.produto.codigo} (video ${r.origemDoVideo}, legenda ${r.porIa ? 'IA' : 'simples'}) para ${quandoPorExtenso(post.quando!)} em ${redes.join(',')}`);
    return {
      preparado: true, id: post.id, produto: r.produto.nome, codigo: r.produto.codigo, link: linkDoProduto(r.produto.codigo),
      quando: quandoPorExtenso(post.quando!), redes: redes.map((x) => NOME_DA_REDE[x]), video: r.origemDoVideo === 'aba-videos' ? 'da aba Videos (aprovado)' : 'montado com as fotos',
      modo: config.postDiaModo, legendaPorIa: r.porIa, pulados,
      observacao: config.postDiaModo === 'automatico' ? 'Sem previa (modo automatico).' : 'A previa ja esta no chat.',
    };
  }
  return { erro: 'Nenhum dos produtos da fila serviu hoje.', pulados };
}

async function trocar(post: Post): Promise<void> {
  const r = await prepararPostDoDia({ quando: post.quando ? new Date(post.quando) : undefined });
  if (r.erro) await enviar(post.chat, `Nao achei outro produto: ${r.erro}${Array.isArray(r.pulados) && r.pulados.length ? `\n${r.pulados.join('\n')}` : ''}`);
}

// ------------------------------------------------------------------------- relogio

let tentouNoDia: string | null = null;

export function devePreparar(agora: Date, historico: Post[], o: { hora: number; horaPrevia: number; modo: string; dias: number[] }, tentouHoje: boolean): boolean {
  if (o.hora < 0 || tentouHoje) return false;
  if (!o.dias.includes(diaDaSemanaEmBrasilia(agora))) return false;
  const { hora } = horaEmBrasilia(agora);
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
  if (!chatDoDono()) {
    logger.info('[POST DO DIA] Desligado (falta TELEGRAM_CHAT_IDS).');
    return;
  }
  setInterval(() => void rodar().catch((err) => logger.warn('[POST DO DIA]', err?.message || err)), 5 * 60000).unref();
  logger.info(`[POST DO DIA] Ligado: ${config.postDiaHora}h, modo ${config.postDiaModo}, redes ligadas agora: ${redesAtivas().join(', ') || 'nenhuma'}.`);
}

// ------------------------------------------------------------------------- ferramentas e rotas

export async function filaDoPostDoDia(): Promise<Record<string, unknown>> {
  const agora = new Date();
  const proximos = ordenarFila(await produtosDoSite(), await postsDoDia(), agora, config.postDiaRepetirDias).slice(0, 7)
    .map((p) => ({ codigo: p.codigo, nome: p.nome, preco: textoDoPreco(p), link: linkDoProduto(p.codigo) }));
  const historico = (await postsDoDia()).slice(-10).reverse().map((p) => ({
    id: p.id, produto: p.automatico?.titulo, estado: p.estado, quando: p.quando ? quandoPorExtenso(p.quando) : undefined,
    redes: p.automatico?.resultados ?? (p.link ? { instagram: { link: p.link } } : undefined), erro: p.erro,
  }));
  return {
    ligado: config.postDiaHora >= 0, redesLigadas: redesAtivas().map((r) => NOME_DA_REDE[r]),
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

export async function estadoDasRedes(): Promise<Record<string, unknown>> {
  return {
    instagram: { ligado: instagramConfigurado() },
    facebook: { ligado: facebookConfigurado() },
    tiktok: { ligado: tiktokConfigurado(), ...(tiktokConfigurado() ? await cofreTiktok.estado() : {}), privacidade: config.tiktokPrivacidade },
    youtube: { ligado: youtubeConfigurado(), ...(youtubeConfigurado() ? await cofreYoutube.estado() : {}), privacidade: config.youtubePrivacidade },
  };
}

export async function postDoDiaRoutes(app: FastifyInstance): Promise<void> {
  /** /debug/post-do-dia?key= : redes, fila e historico. &preparar=1 prepara agora; &codigo=XYZ forca um produto do site. */
  app.get('/debug/post-do-dia', async (req) => {
    const q = (req.query ?? {}) as { preparar?: string; codigo?: string };
    const saida: Record<string, unknown> = await filaDoPostDoDia().catch((err: any) => ({ erro: err?.message || String(err) }));
    saida.redes = await estadoDasRedes();
    if (q.preparar === '1') saida.preparado = await prepararPostDoDia({ codigo: q.codigo || undefined });
    return saida;
  });

  /**
   * Login de uma vez no TikTok e no YouTube: /oauth/<rede>/entrar?key=SERVICE_API_KEY leva para a tela da rede, que
   * volta em /oauth/<rede>/volta com o codigo; o Gerente troca pelo token e guarda em data/ (renova sozinho).
   */
  const redesOauth = {
    tiktok: { nome: 'TikTok', ligado: tiktokConfigurado, url: urlDeEntradaTiktok, concluir: concluirEntradaTiktok, falta: 'TIKTOK_CLIENT_KEY e TIKTOK_CLIENT_SECRET' },
    youtube: { nome: 'YouTube', ligado: youtubeConfigurado, url: urlDeEntradaYoutube, concluir: concluirEntradaYoutube, falta: 'YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET' },
  } as const;
  const pagina = (titulo: string, texto: string) =>
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${titulo}</title>` +
    `<body style="font-family:system-ui;max-width:520px;margin:60px auto;padding:0 20px"><h2>${titulo}</h2><p>${texto}</p></body>`;
  const escapar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

  app.get('/oauth/:rede/entrar', async (req, reply) => {
    const r = redesOauth[(req.params as { rede: string }).rede as keyof typeof redesOauth];
    if (!r) return reply.code(404).send({ mensagem: 'nao encontrado' });
    if (!config.serviceApiKey || (req.query as { key?: string })?.key !== config.serviceApiKey) {
      return reply.code(401).type('text/html').send(pagina('Acesso negado', 'Abra este endereco com ?key=SUA_SERVICE_API_KEY no fim.'));
    }
    if (!r.ligado()) return reply.code(503).type('text/html').send(pagina(`${r.nome} nao configurado`, `Coloque ${r.falta} (e BASE_URL) no Gerente e reinicie.`));
    return reply.redirect(r.url(novoEstado()));
  });

  app.get('/oauth/:rede/volta', async (req, reply) => {
    const r = redesOauth[(req.params as { rede: string }).rede as keyof typeof redesOauth];
    if (!r) return reply.code(404).send({ mensagem: 'nao encontrado' });
    const q = (req.query ?? {}) as { code?: string; state?: string; error?: string; error_description?: string };
    reply.type('text/html');
    if (!conferirEstado(q.state)) return reply.code(400).send(pagina('Link vencido', 'Comece de novo pelo endereco /oauth/.../entrar (vale 15 minutos).'));
    if (q.error || !q.code) return reply.code(400).send(pagina(`${r.nome} recusou`, escapar(q.error_description || q.error || 'sem codigo')));
    try {
      await r.concluir(q.code);
      logger.info(`[POST DO DIA] ${r.nome} conectado.`);
      return reply.send(pagina(`${r.nome} conectado ✅`, 'Pode fechar esta pagina. O post do dia ja vai sair nesta rede tambem.'));
    } catch (err: any) {
      return reply.code(502).send(pagina(`Nao consegui conectar o ${r.nome}`, escapar(err?.message || String(err))));
    }
  });
}
