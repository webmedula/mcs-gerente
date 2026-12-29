import { FastifyInstance } from 'fastify';
import { createReadStream, promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from './config';
import { logger } from './logger';
import { telegramApi, enviar } from './routes/telegram';
import { publicarNoFacebook } from './integracoes/facebook';
import { publicarNoTiktok } from './integracoes/tiktok';
import { publicarNoYoutube } from './integracoes/youtube';
import {
  conta, estadoDoInstagram, Formato, instagramConfigurado, limiteDePostagem, publicar, renovarTokenSePreciso, validadeDoToken,
} from './integracoes/instagram';

/**
 * POSTAGENS NO INSTAGRAM PELO TELEGRAM (v1.13.0).
 *
 * Fluxo:
 * 1. O dono manda foto(s) ou video no Telegram (album vira carrossel). O Gerente baixa, guarda em INSTAGRAM_MIDIA_PASTA
 *    com nome aleatorio e serve em BASE_URL/midia/<nome>, que e de onde a Meta busca.
 * 2. Pede "posta com a legenda X" (agora ou "sexta as 18h"). A IA chama instagram_preparar_post, que cria um RASCUNHO
 *    e manda a PREVIA no Telegram: as fotos, a legenda exata, o horario e os botoes Publicar / Cancelar.
 * 3. So o BOTAO publica (ou agenda). A IA nao tem ferramenta de publicar: nenhuma frase mal entendida vira post.
 * 4. Agendado: a cada minuto o Gerente confere e publica na hora marcada, e avisa no Telegram com o link.
 *
 * Tudo fica em INSTAGRAM_ARQUIVO (data/instagram.json): monte /app/data como volume para nao perder os agendados no deploy.
 */

export type Rede = 'instagram' | 'facebook' | 'tiktok' | 'youtube';
export const NOME_DA_REDE: Record<Rede, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' };

export type EstadoDoPost = 'rascunho' | 'agendado' | 'publicando' | 'publicado' | 'erro' | 'cancelado';

export interface Midia {
  nome: string;
  tipo: 'foto' | 'video';
  /** file_id do Telegram: a previa reenvia a mesma foto sem subir de novo. Vazio (post do dia) = a previa manda pelo endereco publico. */
  fileId: string;
  largura?: number;
  altura?: number;
  chat: string;
  recebidaEm: string;
  usada?: boolean;
}

export interface Post {
  id: string;
  chat: string;
  estado: EstadoDoPost;
  formato: Formato;
  legenda: string;
  midias: Midia[];
  /** ISO. Vazio = publicar quando o dono tocar no botao. */
  quando?: string;
  criadoEm: string;
  previaMsgId?: number;
  publicadoEm?: string;
  link?: string;
  erro?: string;
  /** v1.15.0: post do dia (produto escolhido sozinho). modo veto = ja nasce agendado e a previa so tem Cancelar/Trocar. */
  automatico?: {
    /** v1.14.0 (produto do ML). */
    itemId?: string;
    /** v1.16.0: codigo do produto no site mcs.ind.br. */
    codigo?: string;
    titulo: string;
    modo: 'veto' | 'aprovar' | 'automatico';
    /** v1.16.0: o mesmo video em varias redes, cada uma com a sua legenda. Sem redes = so Instagram (v1.14.0). */
    redes?: Rede[];
    legendas?: Partial<Record<Rede, string>>;
    youtubeTitulo?: string;
    tags?: string[];
    resultados?: Partial<Record<Rede, { link?: string; erro?: string; privado?: boolean }>>;
  };
}

interface Banco {
  posts: Post[];
  recebidas: Midia[];
}

const FUSO = 'America/Sao_Paulo';
const MAX_LEGENDA = 2200;
const MAX_BYTES_TELEGRAM = 20 * 1024 * 1024; // getFile do bot so baixa ate 20 MB

let banco: Banco | null = null;
let gravando: Promise<void> = Promise.resolve();

async function carregar(): Promise<Banco> {
  if (banco) return banco;
  try {
    const j = JSON.parse(await fs.readFile(config.instagramArquivo, 'utf8'));
    banco = { posts: Array.isArray(j?.posts) ? j.posts : [], recebidas: Array.isArray(j?.recebidas) ? j.recebidas : [] };
  } catch {
    banco = { posts: [], recebidas: [] };
  }
  return banco;
}

function salvar(): Promise<void> {
  const copia = JSON.stringify(banco, null, 2);
  gravando = gravando.then(async () => {
    await fs.mkdir(dirname(config.instagramArquivo), { recursive: true });
    await fs.writeFile(config.instagramArquivo, copia);
  }).catch((err) => logger.warn('[INSTAGRAM] Falha ao gravar:', err?.message || err));
  return gravando;
}

// ------------------------------------------------------------------------- horarios

/** "YYYY-MM-DDTHH:MM" em Brasilia -> Date. Exportada para teste. */
export function lerQuando(v: unknown): Date | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function quandoPorExtenso(iso: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${String(p.weekday).replace('.', '')} ${p.day}/${p.month} as ${p.hour}:${p.minute}`;
}

/** Foto do feed: a Meta so aceita de 4:5 (0,8) a 1,91:1. Devolve o problema ou null. Exportada para teste. */
export function problemaDeProporcao(m: Pick<Midia, 'largura' | 'altura' | 'tipo'>, formato: Formato): string | null {
  if (formato === 'story' || m.tipo === 'video' || !m.largura || !m.altura) return null;
  const r = m.largura / m.altura;
  if (r < 0.79) return `a foto e vertical demais (${m.largura}x${m.altura}). No feed o Instagram aceita no maximo 4:5. Corte a foto (ou peca como story) e mande de novo.`;
  if (r > 1.92) return `a foto e deitada demais (${m.largura}x${m.altura}). No feed o Instagram aceita no maximo 1,91:1. Corte a foto e mande de novo.`;
  return null;
}

const urlPublica = (m: Midia) => `${config.baseUrl}/midia/${m.nome}`;
const novoId = () => randomBytes(3).toString('hex');

// ------------------------------------------------------------------------- midia recebida no Telegram

/** Tira da mensagem do Telegram a foto/video que interessa. Exportada para teste. */
export function midiaDaMensagem(msg: any): { fileId: string; tipo: 'foto' | 'video'; largura?: number; altura?: number; bytes?: number } | { erro: string } | null {
  if (Array.isArray(msg?.photo) && msg.photo.length) {
    const maior = [...msg.photo].sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
    return { fileId: maior.file_id, tipo: 'foto', largura: maior.width, altura: maior.height, bytes: maior.file_size };
  }
  if (msg?.video) return { fileId: msg.video.file_id, tipo: 'video', largura: msg.video.width, altura: msg.video.height, bytes: msg.video.file_size };
  const doc = msg?.document;
  if (doc) {
    const mime = String(doc.mime_type ?? '');
    if (mime === 'image/jpeg') return { fileId: doc.file_id, tipo: 'foto', bytes: doc.file_size };
    if (mime === 'video/mp4' || mime === 'video/quicktime') return { fileId: doc.file_id, tipo: 'video', bytes: doc.file_size };
    if (mime.startsWith('image/')) return { erro: 'O Instagram so aceita foto JPEG. Mande a imagem como foto (sem ser "arquivo") que o Telegram converte.' };
  }
  return null;
}

/** Baixa a midia do Telegram e guarda para um post. */
export async function receberMidia(chatId: string, msg: any): Promise<Midia | { erro: string } | null> {
  const achada = midiaDaMensagem(msg);
  if (!achada || 'erro' in achada) return achada;
  if (achada.bytes && achada.bytes > MAX_BYTES_TELEGRAM) {
    return { erro: 'Esse arquivo passa de 20 MB, e o Telegram nao deixa o bot baixar. Mande um video mais curto ou comprimido.' };
  }
  const arq = await telegramApi('getFile', { file_id: achada.fileId });
  const res = await fetch(`https://api.telegram.org/file/bot${config.telegramBotToken}/${arq.file_path}`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Nao consegui baixar a midia do Telegram (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (achada.tipo === 'foto' && !(bytes[0] === 0xff && bytes[1] === 0xd8)) {
    return { erro: 'O Instagram so aceita foto JPEG. Mande a imagem como foto (sem ser "arquivo").' };
  }
  const nome = `${randomBytes(16).toString('hex')}.${achada.tipo === 'foto' ? 'jpg' : 'mp4'}`;
  await fs.mkdir(config.instagramMidiaPasta, { recursive: true });
  await fs.writeFile(join(config.instagramMidiaPasta, nome), bytes);
  const m: Midia = { nome, tipo: achada.tipo, fileId: achada.fileId, largura: achada.largura, altura: achada.altura, chat: chatId, recebidaEm: new Date().toISOString() };
  const b = await carregar();
  b.recebidas.push(m);
  await salvar();
  return m;
}

/** Fotos/videos que o dono mandou nas ultimas 24 h e ainda nao foram para um post. */
export async function midiasPendentes(chatId: string): Promise<Midia[]> {
  const b = await carregar();
  const limite = Date.now() - 86400000;
  return b.recebidas.filter((m) => m.chat === chatId && !m.usada && Date.parse(m.recebidaEm) > limite);
}

// ------------------------------------------------------------------------- previa e botoes

async function tirarBotoes(post: Post): Promise<void> {
  if (!post.previaMsgId) return;
  await telegramApi('editMessageReplyMarkup', { chat_id: post.chat, message_id: post.previaMsgId, reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
}

async function enviarPrevia(post: Post): Promise<void> {
  const origem = (m: Midia) => m.fileId || urlPublica(m);
  if (post.midias.length === 1) {
    const m = post.midias[0];
    await telegramApi(m.tipo === 'video' ? 'sendVideo' : 'sendPhoto', { chat_id: post.chat, [m.tipo === 'video' ? 'video' : 'photo']: origem(m) });
  } else {
    await telegramApi('sendMediaGroup', {
      chat_id: post.chat,
      media: post.midias.map((m) => ({ type: m.tipo === 'video' ? 'video' : 'photo', media: origem(m) })),
    });
  }
  const usuario = await conta().then((c) => (c.usuario ? ` @${c.usuario}` : '')).catch(() => '');
  const tipo = post.formato === 'story'
    ? `story${post.midias.length > 1 ? ` (${post.midias.length})` : ''}`
    : post.midias.length > 1 ? `carrossel com ${post.midias.length}` : post.midias[0].tipo === 'video' ? 'reels' : 'foto no feed';
  const auto = post.automatico;
  const redes = auto?.redes?.length ? auto.redes.map((r) => NOME_DA_REDE[r]).join(', ') : '';
  const texto = [
    auto ? `📣 Post do dia: ${auto.titulo}` : `Previa do post no Instagram${usuario}`,
    redes ? `Redes: ${redes}` : `Tipo: ${tipo}${auto ? ` no Instagram${usuario}` : ''}`,
    `Quando: ${post.quando ? quandoPorExtenso(post.quando) : 'agora, ao tocar em Publicar'}`,
    '',
    post.formato === 'story' ? '(story nao tem legenda)' : `Legenda:\n${post.legenda || '(sem legenda)'}`,
    '',
    auto?.modo === 'veto'
      ? 'Ja esta agendado: sai sozinho no horario. Toque em Cancelar para nao postar hoje ou em Trocar para outro produto. Para mudar a legenda, me diga a nova.'
      : auto
        ? 'So sai se voce tocar em Agendar. Trocar escolhe outro produto.'
        : post.quando ? 'Toque em Agendar para confirmar.' : 'Toque em Publicar para postar.',
  ].join('\n');
  const botoes = auto?.modo === 'veto'
    ? [{ text: '🔄 Trocar produto', callback_data: `ig:tr:${post.id}` }, { text: '❌ Cancelar', callback_data: `ig:no:${post.id}` }]
    : [
      { text: post.quando ? '✅ Agendar' : '✅ Publicar', callback_data: `ig:ok:${post.id}` },
      ...(auto ? [{ text: '🔄 Trocar', callback_data: `ig:tr:${post.id}` }] : []),
      { text: '❌ Cancelar', callback_data: `ig:no:${post.id}` },
    ];
  const msg = await telegramApi('sendMessage', {
    chat_id: post.chat,
    text: texto.slice(0, 4096),
    reply_markup: { inline_keyboard: [botoes] },
  });
  post.previaMsgId = msg?.message_id;
}

export interface PedidoDePost {
  legenda?: string;
  formato?: Formato;
  quando?: string;
  /** Usar so as N ultimas midias recebidas (padrao: todas as pendentes, ate 10). */
  quantas?: number;
}

/** Cria o rascunho e manda a previa com os botoes. NAO publica. */
export async function prepararPost(chatId: string, pedido: PedidoDePost): Promise<Record<string, unknown>> {
  if (!instagramConfigurado()) return { erro: `Instagram nao configurado no Gerente (falta ${estadoDoInstagram().falta.join(', ')}).` };
  const formato: Formato = pedido.formato === 'story' ? 'story' : 'feed';
  const legenda = String(pedido.legenda ?? '').trim();
  if (formato === 'feed' && legenda.length > MAX_LEGENDA) return { erro: `Legenda com ${legenda.length} caracteres; o Instagram aceita ate ${MAX_LEGENDA}.` };
  if ((legenda.match(/#/g) ?? []).length > 30) return { erro: 'O Instagram aceita no maximo 30 hashtags.' };

  let quando: string | undefined;
  if (pedido.quando) {
    const d = lerQuando(pedido.quando);
    if (!d) return { erro: 'Horario invalido. Use "YYYY-MM-DDTHH:MM", horario de Brasilia.' };
    if (d.getTime() < Date.now() + 60_000) return { erro: 'Esse horario ja passou. Para postar agora, prepare sem horario.' };
    if (d.getTime() > Date.now() + 75 * 86400000) return { erro: 'Da para agendar ate 75 dias para frente.' };
    quando = d.toISOString();
  }

  let midias = await midiasPendentes(chatId);
  if (!midias.length) return { erro: 'Nao tenho foto nem video para postar. Peca para o dono mandar a foto aqui no Telegram (pode ser um album para carrossel).' };
  const n = Number(pedido.quantas);
  if (Number.isFinite(n) && n >= 1) midias = midias.slice(-Math.trunc(n));
  if (midias.length > 10) midias = midias.slice(-10);
  for (const m of midias) {
    const p = problemaDeProporcao(m, formato);
    if (p) return { erro: `Nao da para postar: ${p}` };
  }

  const b = await carregar();
  // Previa nova substitui a anterior ainda nao confirmada (ex.: "muda a legenda").
  for (const velho of b.posts.filter((p) => p.chat === chatId && p.estado === 'rascunho' && !p.automatico)) {
    velho.estado = 'cancelado';
    await tirarBotoes(velho);
  }
  const post: Post = { id: novoId(), chat: chatId, estado: 'rascunho', formato, legenda, midias, quando, criadoEm: new Date().toISOString() };
  b.posts.push(post);
  await enviarPrevia(post);
  await salvar();
  return {
    previaEnviada: true,
    id: post.id,
    tipo: formato === 'story' ? 'story' : midias.length > 1 ? 'carrossel' : midias[0].tipo === 'video' ? 'reels' : 'foto',
    fotosEVideos: midias.length,
    quando: quando ? quandoPorExtenso(quando) : 'quando o dono tocar em Publicar',
    observacao: 'A previa com os botoes ja esta no chat. NAO diga que publicou: so o botao publica. Diga em uma linha que a previa esta acima.',
  };
}

/** v1.16.0: o mesmo video em cada rede do post do dia. Uma rede que falha nao impede as outras. */
async function publicarEmRedes(post: Post): Promise<void> {
  const auto = post.automatico!;
  const video = post.midias.find((m) => m.tipo === 'video');
  if (!video) throw new Error('Post do dia sem video.');
  const bytes = await fs.readFile(join(config.instagramMidiaPasta, video.nome));
  const leg = (r: Rede) => auto.legendas?.[r] ?? post.legenda;
  auto.resultados = auto.resultados ?? {};
  for (const rede of auto.redes ?? []) {
    if (auto.resultados[rede]?.link || (auto.resultados[rede] && !auto.resultados[rede]!.erro)) continue; // ja saiu nessa rede
    try {
      if (rede === 'instagram') {
        const r = await publicar([{ tipo: 'video', url: urlPublica(video) }], leg('instagram'), 'feed');
        auto.resultados.instagram = { link: r.link };
      } else if (rede === 'facebook') {
        auto.resultados.facebook = { link: (await publicarNoFacebook(urlPublica(video), leg('facebook'), auto.titulo)).link };
      } else if (rede === 'tiktok') {
        const r = await publicarNoTiktok(bytes, leg('tiktok'));
        auto.resultados.tiktok = { link: r.link, privado: r.privado };
      } else if (rede === 'youtube') {
        const r = await publicarNoYoutube(bytes, auto.youtubeTitulo || auto.titulo, leg('youtube'), auto.tags ?? []);
        auto.resultados.youtube = { link: r.link, privado: r.privacidade !== 'public' };
      }
    } catch (err: any) {
      auto.resultados[rede] = { erro: err?.message || String(err) };
      logger.warn(`[POST DO DIA] ${rede} falhou no post ${post.id}:`, auto.resultados[rede]!.erro);
    }
    await salvar();
  }
  const ok = (auto.redes ?? []).filter((r) => !auto.resultados![r]?.erro);
  post.estado = ok.length ? 'publicado' : 'erro';
  post.publicadoEm = ok.length ? new Date().toISOString() : undefined;
  post.link = ok.map((r) => auto.resultados![r]?.link).find(Boolean);
  post.erro = ok.length ? undefined : 'Nenhuma rede aceitou o post.';
  await salvar();
  const linhas = (auto.redes ?? []).map((r) => {
    const x = auto.resultados![r]!;
    if (x.erro) return `❌ ${NOME_DA_REDE[r]}: ${x.erro}`;
    return `✅ ${NOME_DA_REDE[r]}${x.privado ? ' (privado ate a rede aprovar o app)' : ''}${x.link ? `: ${x.link}` : ''}`;
  });
  await enviar(post.chat, `${ok.length ? '📣 Post do dia publicado' : 'O post do dia nao saiu'}: ${auto.titulo}\n\n${linhas.join('\n')}`);
}

async function publicarPost(post: Post): Promise<void> {
  if (post.automatico?.redes?.length) {
    post.estado = 'publicando';
    await salvar();
    try {
      await publicarEmRedes(post);
    } catch (err: any) {
      post.estado = 'erro';
      post.erro = err?.message || String(err);
      await salvar();
      await enviar(post.chat, `O post do dia nao saiu: ${post.erro}`);
    }
    return;
  }
  const b = await carregar();
  post.estado = 'publicando';
  await salvar();
  try {
    const r = await publicar(post.midias.map((m) => ({ tipo: m.tipo, url: urlPublica(m) })), post.legenda, post.formato);
    post.estado = 'publicado';
    post.publicadoEm = new Date().toISOString();
    post.link = r.link;
    post.erro = undefined;
    for (const m of post.midias) {
      const r2 = b.recebidas.find((x) => x.nome === m.nome);
      if (r2) r2.usada = true;
    }
    await salvar();
    logger.info(`[INSTAGRAM] Post ${post.id} publicado ${r.link ?? r.ids.join(',')}`);
    await enviar(post.chat, `✅ Publicado no Instagram.${r.link ? `\n${r.link}` : ''}`);
  } catch (err: any) {
    post.estado = 'erro';
    post.erro = err?.message || String(err);
    await salvar();
    logger.warn(`[INSTAGRAM] Falha ao publicar ${post.id}:`, post.erro);
    await enviar(post.chat, `Nao consegui publicar no Instagram: ${post.erro}\n\nAs fotos continuam guardadas: e so pedir de novo.`);
  }
}

/** Botao da previa. So o dono (chat liberado) chega aqui: a rota confere antes. */
export async function tratarBotao(callback: any): Promise<void> {
  const [, acao, id] = String(callback?.data ?? '').split(':');
  const chatId = String(callback?.message?.chat?.id ?? '');
  const b = await carregar();
  const post = b.posts.find((p) => p.id === id && p.chat === chatId);
  const responder = (text: string) => telegramApi('answerCallbackQuery', { callback_query_id: callback.id, text }).catch(() => undefined);

  // v1.15.0: o post do dia no modo veto ja nasce agendado; Cancelar e Trocar valem enquanto nao sair.
  const vetavel = post?.automatico && post.estado === 'agendado' && (acao === 'no' || acao === 'tr');
  if (!post || (post.estado !== 'rascunho' && !vetavel)) {
    await responder(post ? `Esse post ja esta ${post.estado}.` : 'Previa nao encontrada.');
    await telegramApi('editMessageReplyMarkup', { chat_id: chatId, message_id: callback?.message?.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
    return;
  }
  await tirarBotoes(post);

  if (acao === 'no') {
    post.estado = 'cancelado';
    await salvar();
    await responder('Cancelado.');
    await enviar(chatId, post.automatico ? 'Cancelado. O post do dia de hoje nao vai sair; amanha tem outro.' : 'Cancelado. Nada foi postado.');
    return;
  }

  if (acao === 'tr') {
    post.estado = 'cancelado';
    await salvar();
    await responder('Escolhendo outro produto...');
    if (!aoTrocar || !post.automatico) {
      await enviar(chatId, 'Cancelado. Nao consegui escolher outro produto agora.');
      return;
    }
    await aoTrocar(post).catch((err: any) => enviar(chatId, `Nao consegui trocar o produto: ${err?.message || err}`));
    return;
  }

  if (post.quando && Date.parse(post.quando) > Date.now() + 60_000) {
    post.estado = 'agendado';
    for (const m of post.midias) {
      const r = b.recebidas.find((x) => x.nome === m.nome);
      if (r) r.usada = true;
    }
    await salvar();
    await responder('Agendado.');
    await enviar(chatId, `🗓️ Agendado para ${quandoPorExtenso(post.quando)}. Te aviso aqui quando sair. Para desistir: "cancela o post agendado".`);
    return;
  }

  await responder('Publicando...');
  await enviar(chatId, 'Publicando no Instagram...');
  await publicarPost(post);
}

// ------------------------------------------------------------------------- post do dia (v1.15.0)

/** O post do dia registra aqui o que fazer no botao Trocar (evita import circular). */
let aoTrocar: ((post: Post) => Promise<void>) | null = null;
export function quandoTrocar(fn: (post: Post) => Promise<void>): void {
  aoTrocar = fn;
}

/** Guarda bytes baixados (foto do anuncio ou video da aba Videos) como midia publica, sem file_id do Telegram. */
export async function guardarMidia(chat: string, bytes: Buffer, tipo: 'foto' | 'video', largura?: number, altura?: number): Promise<Midia> {
  const nome = `${randomBytes(16).toString('hex')}.${tipo === 'foto' ? 'jpg' : 'mp4'}`;
  await fs.mkdir(config.instagramMidiaPasta, { recursive: true });
  await fs.writeFile(join(config.instagramMidiaPasta, nome), bytes);
  return { nome, tipo, fileId: '', largura, altura, chat, recebidaEm: new Date().toISOString(), usada: true };
}

/**
 * Cria o post do dia. veto: ja nasce AGENDADO (sai sozinho; a previa tem Trocar/Cancelar). aprovar: rascunho com horario
 * (so sai no botao Agendar). automatico: agendado sem previa.
 */
export async function criarPostDoDia(chat: string, midias: Midia[], legenda: string, quando: Date, automatico: NonNullable<Post['automatico']>): Promise<Post> {
  const b = await carregar();
  const post: Post = {
    id: novoId(), chat, estado: automatico.modo === 'aprovar' ? 'rascunho' : 'agendado', formato: 'feed',
    legenda: legenda.slice(0, MAX_LEGENDA), midias, quando: quando.toISOString(), criadoEm: new Date().toISOString(), automatico,
  };
  b.posts.push(post);
  if (automatico.modo !== 'automatico') await enviarPrevia(post);
  await salvar();
  return post;
}

/** Posts do dia (para o historico e para nao repetir produto). */
export async function postsDoDia(): Promise<Post[]> {
  return (await carregar()).posts.filter((p) => p.automatico);
}

/** Troca a legenda do post do dia que ainda nao saiu. */
export async function mudarLegendaDoPostDoDia(chatId: string, legenda: string): Promise<Record<string, unknown>> {
  const b = await carregar();
  const alvo = [...b.posts].reverse().find((p) => p.automatico && p.chat === chatId && (p.estado === 'agendado' || p.estado === 'rascunho'));
  if (!alvo) return { erro: 'Nao ha post do dia esperando para sair.' };
  const nova = legenda.trim();
  if (!nova) return { erro: 'Legenda vazia.' };
  if (nova.length > MAX_LEGENDA) return { erro: `Legenda com ${nova.length} caracteres; o Instagram aceita ate ${MAX_LEGENDA}.` };
  if ((nova.match(/#/g) ?? []).length > 30) return { erro: 'O Instagram aceita no maximo 30 hashtags.' };
  alvo.legenda = nova;
  // v1.16.0: a legenda que o dono mandou vale igual em todas as redes (no YouTube vira a descricao).
  if (alvo.automatico?.legendas) for (const r of Object.keys(alvo.automatico.legendas) as Rede[]) alvo.automatico.legendas[r] = nova.slice(0, r === 'tiktok' ? 2200 : 5000);
  await tirarBotoes(alvo);
  await enviarPrevia(alvo);
  await salvar();
  return { atualizado: true, id: alvo.id, quando: alvo.quando ? quandoPorExtenso(alvo.quando) : undefined, observacao: 'A previa nova ja esta no chat.' };
}

// ------------------------------------------------------------------------- consulta e cancelamento (ferramentas)

const resumo = (p: Post) => ({
  id: p.id,
  estado: p.estado,
  tipo: p.formato === 'story' ? 'story' : p.midias.length > 1 ? 'carrossel' : p.midias[0]?.tipo === 'video' ? 'reels' : 'foto',
  legenda: p.legenda.slice(0, 120),
  quando: p.quando ? quandoPorExtenso(p.quando) : undefined,
  publicadoEm: p.publicadoEm ? quandoPorExtenso(p.publicadoEm) : undefined,
  link: p.link,
  erro: p.erro,
  postDoDia: p.automatico ? p.automatico.titulo : undefined,
});

export async function listarPosts(): Promise<Record<string, unknown>> {
  const b = await carregar();
  const agendados = b.posts.filter((p) => p.estado === 'agendado').sort((a, c) => String(a.quando).localeCompare(String(c.quando)));
  const recentes = b.posts.filter((p) => p.estado === 'publicado' || p.estado === 'erro').slice(-10).reverse();
  return { agendados: agendados.map(resumo), ultimos: recentes.map(resumo) };
}

export async function cancelarAgendado(chatId: string | undefined, id: string): Promise<Record<string, unknown>> {
  const b = await carregar();
  const alvo = b.posts.find((p) => p.id === id.trim() && (p.estado === 'agendado' || p.estado === 'rascunho'));
  if (!alvo) return { erro: 'Nao achei post agendado com esse id. Veja a lista com instagram_posts.' };
  if (chatId && alvo.chat !== chatId && !config.telegramChatIds.includes(chatId)) return { erro: 'Post de outra conversa.' };
  alvo.estado = 'cancelado';
  for (const m of alvo.midias) {
    const r = b.recebidas.find((x) => x.nome === m.nome);
    if (r) r.usada = false; // as fotos voltam a ficar disponiveis
  }
  await tirarBotoes(alvo);
  await salvar();
  return { cancelado: resumo(alvo) };
}

export async function estadoDaConta(): Promise<Record<string, unknown>> {
  const c = await conta();
  return { usuario: c.usuario ? `@${c.usuario}` : undefined, limite24h: await limiteDePostagem(), tokenValeAte: await validadeDoToken() };
}

// ------------------------------------------------------------------------- relogio

/** Publica os agendados que venceram, expira previas velhas e limpa arquivos. Exportada para teste. */
export async function rodarRelogio(agora = Date.now()): Promise<void> {
  const b = await carregar();
  let mudou = false;
  for (const p of b.posts) {
    const passouDoHorario = p.automatico && p.quando && agora > Date.parse(p.quando) + 3600000;
    if (p.estado === 'rascunho' && (agora - Date.parse(p.criadoEm) > 86400000 || passouDoHorario)) {
      p.estado = 'cancelado';
      mudou = true;
      await tirarBotoes(p);
    }
  }
  if (mudou) await salvar();

  for (const p of b.posts.filter((x) => x.estado === 'agendado' && Date.parse(x.quando!) <= agora)) {
    if (agora - Date.parse(p.quando!) > 12 * 3600000) {
      p.estado = 'erro';
      p.erro = 'O Gerente estava fora do ar no horario marcado e passou de 12 h. Peca de novo se ainda quiser postar.';
      await salvar();
      await enviar(p.chat, `O post agendado para ${quandoPorExtenso(p.quando!)} nao saiu: ${p.erro}`);
      continue;
    }
    await publicarPost(p);
  }
}

async function limparArquivos(): Promise<void> {
  const b = await carregar();
  const emUso = new Set(b.posts.filter((p) => p.estado === 'rascunho' || p.estado === 'agendado' || p.estado === 'publicando').flatMap((p) => p.midias.map((m) => m.nome)));
  const limite = Date.now() - 3 * 86400000;
  const antes = b.recebidas.length;
  b.recebidas = b.recebidas.filter((m) => emUso.has(m.nome) || Date.parse(m.recebidaEm) > limite);
  const ficam = new Set(b.recebidas.map((m) => m.nome));
  try {
    for (const nome of await fs.readdir(config.instagramMidiaPasta)) {
      if (!ficam.has(nome) && !emUso.has(nome)) await fs.unlink(join(config.instagramMidiaPasta, nome)).catch(() => undefined);
    }
  } catch {
    /* pasta ainda nao existe */
  }
  // Historico: guarda os ultimos 200 posts.
  if (b.posts.length > 200) b.posts = b.posts.filter((p) => p.estado === 'agendado' || p.estado === 'rascunho').concat(b.posts.filter((p) => p.estado !== 'agendado' && p.estado !== 'rascunho').slice(-150));
  if (b.recebidas.length !== antes || b.posts.length > 0) await salvar();
}

export async function startPostagens(): Promise<void> {
  if (!instagramConfigurado()) {
    logger.info(`[INSTAGRAM] Desligado (falta ${estadoDoInstagram().falta.join(', ')}).`);
    return;
  }
  const b = await carregar();
  // Reinicio no meio de uma publicacao: nao sabemos se saiu. Nao tenta de novo sozinho para nao postar duas vezes.
  for (const p of b.posts.filter((x) => x.estado === 'publicando')) {
    p.estado = 'erro';
    p.erro = 'O Gerente reiniciou durante a publicacao. Confira no Instagram se o post saiu antes de pedir de novo.';
    await enviar(p.chat, `Atencao: ${p.erro}`);
  }
  await salvar();
  const diario = async () => {
    await renovarTokenSePreciso().catch((err) => logger.warn('[INSTAGRAM]', err?.message || err));
    await limparArquivos().catch((err) => logger.warn('[INSTAGRAM] Limpeza:', err?.message || err));
  };
  void diario();
  setInterval(() => void diario(), 24 * 3600000).unref();
  setInterval(() => void rodarRelogio().catch((err) => logger.warn('[INSTAGRAM] Relogio:', err?.message || err)), 60_000).unref();
  const agendados = b.posts.filter((p) => p.estado === 'agendado').length;
  logger.info(`[INSTAGRAM] Ligado. ${agendados} post(s) agendado(s).`);
}

// ------------------------------------------------------------------------- rotas

export async function postagensRoutes(app: FastifyInstance): Promise<void> {
  /** Publica (sem chave): e daqui que a Meta baixa a foto. Nome aleatorio de 128 bits, so midia de post. */
  app.get('/midia/:nome', async (req, reply) => {
    const { nome } = req.params as { nome: string };
    if (!/^[a-f0-9]{32}\.(jpg|mp4)$/.test(nome)) return reply.code(404).send({ mensagem: 'nao encontrado' });
    const caminho = join(config.instagramMidiaPasta, nome);
    const info = await fs.stat(caminho).catch(() => null);
    if (!info) return reply.code(404).send({ mensagem: 'nao encontrado' });
    reply.header('content-type', nome.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4');
    reply.header('content-length', String(info.size));
    reply.header('cache-control', 'no-store');
    return reply.send(createReadStream(caminho));
  });

  /** Estado do Instagram: conta, limite de 24 h, validade do token, agendados. */
  app.get('/debug/instagram', async () => {
    const estado: any = estadoDoInstagram();
    if (!estado.configurado) return estado;
    try {
      Object.assign(estado, await estadoDaConta());
    } catch (err: any) {
      estado.erro = err?.message || String(err);
    }
    Object.assign(estado, await listarPosts());
    return estado;
  });
}

/** So para testes. */
export function _limparPostagens(): void {
  banco = null;
}
