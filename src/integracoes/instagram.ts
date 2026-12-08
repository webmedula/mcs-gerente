import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config';
import { logger } from '../logger';

/**
 * INSTAGRAM (v1.13.0) — API oficial da Meta (Instagram Platform, "content publishing").
 *
 * Dois jeitos de ter o token, e o Gerente aceita os dois:
 * - Login do Instagram (token comeca com "IG", host graph.instagram.com): o mais simples. Conta comercial ou de
 *   criador, NAO precisa de pagina do Facebook. O token vale 60 dias; o Gerente renova sozinho (refresh_access_token)
 *   e guarda o novo no arquivo, entao nao vence enquanto o Gerente estiver no ar.
 * - Login do Facebook (token "EAA...", host graph.facebook.com): conta ligada a uma pagina. Com usuario do sistema do
 *   Gerenciador de Negocios o token nao vence.
 *
 * A Meta nao recebe o arquivo: ela BUSCA a foto/video num endereco publico. Por isso a midia fica em
 * BASE_URL/midia/<nome aleatorio> (rota em postagens.ts). Foto do feed: so JPEG, proporcao entre 4:5 e 1,91:1.
 * Limite da Meta: 100 posts por API a cada 24 h (carrossel conta 1).
 *
 * Aqui so a conversa com a Meta. Quem decide publicar e o botao "Publicar" no Telegram (postagens.ts): a IA
 * prepara, nunca publica.
 */

export interface ItemDoPost {
  tipo: 'foto' | 'video';
  /** Endereco publico que a Meta vai buscar. */
  url: string;
}

export type Formato = 'feed' | 'story';

const ARQUIVO_TOKEN = () => config.instagramArquivo.replace(/\.json$/, '') + '-token.json';
const impressao = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 16);

interface TokenGuardado {
  /** Impressao do INSTAGRAM_TOKEN de onde este veio: trocou a variavel, o guardado deixa de valer. */
  origem: string;
  token: string;
  renovadoEm: string;
  venceEm?: string;
}

let guardado: TokenGuardado | null | undefined;

async function lerGuardado(): Promise<TokenGuardado | null> {
  if (guardado !== undefined) return guardado;
  try {
    const j = JSON.parse(await fs.readFile(ARQUIVO_TOKEN(), 'utf8'));
    guardado = j?.token && j?.origem ? j : null;
  } catch {
    guardado = null;
  }
  return guardado ?? null;
}

async function tokenAtual(): Promise<string> {
  const g = await lerGuardado();
  if (g && g.origem === impressao(config.instagramToken)) return g.token;
  return config.instagramToken;
}

export const pelaContaDoInstagram = (token = config.instagramToken) => token.startsWith('IG');
const host = () => (pelaContaDoInstagram() ? 'https://graph.instagram.com' : 'https://graph.facebook.com');

export function instagramConfigurado(): boolean {
  return !!config.instagramToken && !!config.baseUrl;
}

export function estadoDoInstagram(): { configurado: boolean; falta: string[]; tipoDeToken?: string } {
  const falta: string[] = [];
  if (!config.instagramToken) falta.push('INSTAGRAM_TOKEN');
  if (!config.baseUrl) falta.push('BASE_URL (endereco publico do Gerente, para a Meta buscar as fotos)');
  return {
    configurado: falta.length === 0,
    falta,
    tipoDeToken: config.instagramToken ? (pelaContaDoInstagram() ? 'login do Instagram (IG...)' : 'login do Facebook (EAA...)') : undefined,
  };
}

/** Mensagem de erro da Meta em portugues simples. Exportada para teste. */
export function explicarErro(j: any, status: number): string {
  const e = j?.error;
  const msg = e?.error_user_msg || e?.message || `HTTP ${status}`;
  if (e?.code === 190) return `o token do Instagram venceu ou foi revogado (${msg}). Gere outro no app da Meta e troque INSTAGRAM_TOKEN.`;
  if (e?.code === 10 || e?.code === 200) return `o token nao tem permissao de publicar (${msg}). Precisa da permissao instagram_business_content_publish.`;
  if (e?.code === 9 || e?.code === 4 || e?.code === 32) return `a Meta limitou as chamadas agora (${msg}). Tente de novo mais tarde.`;
  if (e?.error_subcode === 2207026 || /aspect ratio/i.test(msg)) return `a Meta recusou a proporcao da foto (${msg}). No feed vale de 4:5 (vertical) a 1,91:1 (deitada).`;
  if (e?.error_subcode === 2207004 || e?.error_subcode === 2207052) return `a Meta nao conseguiu baixar a midia (${msg}). Confira se BASE_URL abre de fora.`;
  return msg;
}

async function api(metodo: 'GET' | 'POST', caminho: string, params: Record<string, string> = {}): Promise<any> {
  const token = await tokenAtual();
  const corpo = new URLSearchParams({ ...params, access_token: token });
  const url = `${host()}/${config.instagramApiVersion}${caminho}`;
  const res = await fetch(metodo === 'GET' ? `${url}${url.includes('?') ? '&' : '?'}${corpo}` : url, {
    method: metodo,
    headers: metodo === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
    body: metodo === 'POST' ? corpo.toString() : undefined,
    signal: AbortSignal.timeout(config.sistemaTimeoutMs),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || j?.error) throw new Error(`Instagram: ${explicarErro(j, res.status)}`);
  return j;
}

let contaEmCache: { id: string; usuario?: string } | null = null;

/** Id e @ da conta. Com login do Instagram vem de /me; com login do Facebook, da pagina ligada a conta. */
export async function conta(): Promise<{ id: string; usuario?: string }> {
  if (contaEmCache) return contaEmCache;
  if (config.instagramUserId) {
    const j = await api('GET', `/${config.instagramUserId}?fields=username`).catch(() => null);
    return (contaEmCache = { id: config.instagramUserId, usuario: j?.username });
  }
  if (pelaContaDoInstagram()) {
    const j = await api('GET', '/me?fields=user_id,username');
    return (contaEmCache = { id: String(j.user_id ?? j.id), usuario: j.username });
  }
  const j = await api('GET', '/me/accounts?fields=instagram_business_account{id,username}');
  const ig = (j?.data ?? []).map((p: any) => p.instagram_business_account).find(Boolean);
  if (!ig) throw new Error('Instagram: nenhuma conta comercial do Instagram ligada as paginas deste token. Ligue a conta a pagina ou preencha INSTAGRAM_USER_ID.');
  return (contaEmCache = { id: String(ig.id), usuario: ig.username });
}

/** Quantos posts por API ja foram feitos nas ultimas 24 h (limite da Meta: 100). */
export async function limiteDePostagem(): Promise<{ usados: number; limite: number } | null> {
  const { id } = await conta();
  const j = await api('GET', `/${id}/content_publishing_limit?fields=quota_usage,config`).catch(() => null);
  const d = j?.data?.[0];
  return d ? { usados: Number(d.quota_usage ?? 0), limite: Number(d.config?.quota_total ?? 100) } : null;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Intervalo entre as consultas de "ja processou?". Alteravel so nos testes. */
export const _tempos = { intervaloMs: 4000, maxMsFoto: 60_000, maxMsVideo: 5 * 60_000 };

/** Espera a Meta terminar de baixar/processar o container (video demora). */
async function aguardar(idContainer: string, video: boolean): Promise<void> {
  const fim = Date.now() + (video ? _tempos.maxMsVideo : _tempos.maxMsFoto);
  for (;;) {
    const j = await api('GET', `/${idContainer}?fields=status_code,status`);
    if (j?.status_code === 'FINISHED' || j?.status_code === 'PUBLISHED') return;
    if (j?.status_code === 'ERROR' || j?.status_code === 'EXPIRED') {
      throw new Error(`Instagram: a Meta nao aceitou a midia (${j?.status || j.status_code}).`);
    }
    if (Date.now() > fim) throw new Error('Instagram: a Meta demorou demais para processar a midia. Tente de novo.');
    await esperar(_tempos.intervaloMs);
  }
}

/**
 * Publica de verdade. 1 item = foto ou reels; 2 a 10 = carrossel; story = um story por item (sem legenda).
 * Devolve o id e o link do post (do primeiro, no caso de stories).
 */
export async function publicar(itens: ItemDoPost[], legenda: string, formato: Formato = 'feed'): Promise<{ ids: string[]; link?: string }> {
  if (!itens.length) throw new Error('Instagram: post sem foto nem video.');
  const { id } = await conta();
  const ids: string[] = [];

  if (formato === 'story') {
    for (const item of itens) {
      const c = await api('POST', `/${id}/media`, { media_type: 'STORIES', [item.tipo === 'video' ? 'video_url' : 'image_url']: item.url });
      await aguardar(c.id, item.tipo === 'video');
      const p = await api('POST', `/${id}/media_publish`, { creation_id: c.id });
      ids.push(String(p.id));
    }
  } else if (itens.length === 1) {
    const item = itens[0];
    const params: Record<string, string> = item.tipo === 'video'
      ? { media_type: 'REELS', video_url: item.url, caption: legenda }
      : { image_url: item.url, caption: legenda };
    const c = await api('POST', `/${id}/media`, params);
    await aguardar(c.id, item.tipo === 'video');
    const p = await api('POST', `/${id}/media_publish`, { creation_id: c.id });
    ids.push(String(p.id));
  } else {
    if (itens.length > 10) throw new Error('Instagram: carrossel aceita no maximo 10 fotos/videos.');
    const filhos: string[] = [];
    for (const item of itens) {
      const params: Record<string, string> = item.tipo === 'video'
        ? { media_type: 'VIDEO', video_url: item.url, is_carousel_item: 'true' }
        : { image_url: item.url, is_carousel_item: 'true' };
      const c = await api('POST', `/${id}/media`, params);
      await aguardar(c.id, item.tipo === 'video');
      filhos.push(String(c.id));
    }
    const c = await api('POST', `/${id}/media`, { media_type: 'CAROUSEL', children: filhos.join(','), caption: legenda });
    await aguardar(c.id, false);
    const p = await api('POST', `/${id}/media_publish`, { creation_id: c.id });
    ids.push(String(p.id));
  }

  const link = await api('GET', `/${ids[0]}?fields=permalink`).then((j) => j?.permalink as string | undefined).catch(() => undefined);
  return { ids, link };
}

/**
 * Renova o token do login do Instagram (vale 60 dias; a Meta so renova token com mais de 24 h). Roda uma vez por dia
 * e so troca de fato a cada ~10 dias. Token do Facebook nao passa por aqui.
 */
export async function renovarTokenSePreciso(agora = Date.now()): Promise<'renovado' | 'nao-precisa' | 'nao-se-aplica'> {
  if (!config.instagramToken || !pelaContaDoInstagram()) return 'nao-se-aplica';
  const g = await lerGuardado();
  const origem = impressao(config.instagramToken);
  if (g && g.origem === origem && agora - Date.parse(g.renovadoEm) < 10 * 86400000) return 'nao-precisa';
  const atual = g && g.origem === origem ? g.token : config.instagramToken;
  const res = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(atual)}`, {
    signal: AbortSignal.timeout(15000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error(`Instagram: nao consegui renovar o token (${explicarErro(j, res.status)}).`);
  guardado = {
    origem,
    token: j.access_token,
    renovadoEm: new Date(agora).toISOString(),
    venceEm: j.expires_in ? new Date(agora + Number(j.expires_in) * 1000).toISOString() : undefined,
  };
  await fs.mkdir(dirname(ARQUIVO_TOKEN()), { recursive: true });
  await fs.writeFile(ARQUIVO_TOKEN(), JSON.stringify(guardado, null, 2));
  logger.info(`[INSTAGRAM] Token renovado${guardado.venceEm ? ` (vale ate ${guardado.venceEm.slice(0, 10)})` : ''}.`);
  return 'renovado';
}

export async function validadeDoToken(): Promise<string | undefined> {
  const g = await lerGuardado();
  return g && g.origem === impressao(config.instagramToken) ? g.venceEm : undefined;
}

/** So para testes. */
export function _limparInstagram(): void {
  contaEmCache = null;
  guardado = undefined;
}
