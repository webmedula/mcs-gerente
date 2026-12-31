import { config } from '../config';
import { CofreDeToken, TokenOauth } from './tokensOauth';

/**
 * TIKTOK (v1.16.0) — Content Posting API, "Direct Post" de video.
 *
 * Setup (uma vez): app em developers.tiktok.com com Login Kit + Content Posting API (Direct Post ligado), escopos
 * user.info.basic e video.publish, redirect URI = BASE_URL/oauth/tiktok/volta. TIKTOK_CLIENT_KEY e TIKTOK_CLIENT_SECRET no
 * Easypanel e o dono entra uma vez em BASE_URL/oauth/tiktok/entrar?key=SERVICE_API_KEY.
 *
 * Enquanto a TikTok nao auditar o app, todo post sai PRIVADO (SELF_ONLY). Depois da aprovacao, TIKTOK_PRIVACIDADE=PUBLIC_TO_EVERYONE.
 * O video vai por FILE_UPLOAD (o Gerente envia os bytes), sem precisar verificar dominio na TikTok.
 */

const API = 'https://open.tiktokapis.com';
export const tiktokRedirect = () => `${config.baseUrl}/oauth/tiktok/volta`;

export function tiktokConfigurado(): boolean {
  return !!config.tiktokClientKey && !!config.tiktokClientSecret && !!config.baseUrl;
}

async function pedirToken(params: Record<string, string>): Promise<TokenOauth> {
  const res = await fetch(`${API}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: config.tiktokClientKey, client_secret: config.tiktokClientSecret, ...params }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error(`TikTok: login recusado (${j?.error_description || j?.error || `HTTP ${res.status}`}).`);
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token,
    venceEm: Date.now() + Number(j.expires_in ?? 86400) * 1000,
    refreshVenceEm: j.refresh_expires_in ? Date.now() + Number(j.refresh_expires_in) * 1000 : undefined,
    conta: j.open_id,
    guardadoEm: new Date().toISOString(),
  };
}

export const cofreTiktok = new CofreDeToken(() => config.tiktokArquivo, 'TikTok', (refresh) => pedirToken({ grant_type: 'refresh_token', refresh_token: refresh }));

export function urlDeEntradaTiktok(estado: string): string {
  const q = new URLSearchParams({ client_key: config.tiktokClientKey, scope: 'user.info.basic,video.publish', response_type: 'code', redirect_uri: tiktokRedirect(), state: estado });
  return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
}

export async function concluirEntradaTiktok(code: string): Promise<void> {
  await cofreTiktok.gravar(await pedirToken({ grant_type: 'authorization_code', code, redirect_uri: tiktokRedirect() }));
}

async function api(caminho: string, corpo: unknown): Promise<any> {
  const res = await fetch(`${API}${caminho}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await cofreTiktok.token()}`, 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(30000),
  });
  const j: any = await res.json().catch(() => null);
  const erro = j?.error?.code && j.error.code !== 'ok' ? j.error : null;
  if (!res.ok || erro) throw new Error(`TikTok: ${explicarErroTiktok(erro?.code, erro?.message || `HTTP ${res.status}`)}`);
  return j?.data ?? {};
}

/** Exportada para teste. */
export function explicarErroTiktok(codigo: string | undefined, msg: string): string {
  if (codigo === 'unaudited_client_can_only_post_to_private_accounts') return 'o app ainda nao foi aprovado pela TikTok: so da para postar privado (TIKTOK_PRIVACIDADE=SELF_ONLY) e a conta precisa estar privada.';
  if (codigo === 'spam_risk_too_many_posts') return 'limite de posts do dia na TikTok. Tente amanha.';
  if (codigo === 'access_token_invalid' || codigo === 'scope_not_authorized') return `acesso recusado (${msg}). Entre de novo em /oauth/tiktok/entrar.`;
  if (codigo === 'privacy_level_option_mismatch') return `a conta nao aceita a privacidade ${config.tiktokPrivacidade} (${msg}).`;
  return msg;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const _temposTiktok = { intervaloMs: 5000, maxMs: 5 * 60000 };

/** Publica o video. Devolve o id da publicacao e, quando a TikTok informa, o link. */
export async function publicarNoTiktok(video: Buffer, legenda: string): Promise<{ id: string; link?: string; privado: boolean }> {
  const info = await api('/v2/post/publish/creator_info/query/', {});
  const opcoes: string[] = Array.isArray(info?.privacy_level_options) ? info.privacy_level_options : [];
  const privacidade = opcoes.length && !opcoes.includes(config.tiktokPrivacidade) ? (opcoes.includes('SELF_ONLY') ? 'SELF_ONLY' : opcoes[0]) : config.tiktokPrivacidade;
  const init = await api('/v2/post/publish/video/init/', {
    post_info: { title: legenda.slice(0, 2200), privacy_level: privacidade, disable_duet: false, disable_comment: false, disable_stitch: false },
    source_info: { source: 'FILE_UPLOAD', video_size: video.length, chunk_size: video.length, total_chunk_count: 1 },
  });
  if (!init?.upload_url || !init?.publish_id) throw new Error('TikTok: nao devolveu o endereco de envio.');
  const up = await fetch(init.upload_url, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(video.length), 'content-range': `bytes 0-${video.length - 1}/${video.length}` },
    body: video,
    signal: AbortSignal.timeout(120000),
  });
  if (!up.ok) throw new Error(`TikTok: envio do video falhou (HTTP ${up.status}).`);
  const fim = Date.now() + _temposTiktok.maxMs;
  for (;;) {
    const s = await api('/v2/post/publish/status/fetch/', { publish_id: init.publish_id });
    if (s?.status === 'PUBLISH_COMPLETE') {
      const idPost = Array.isArray(s.publicaly_available_post_id) ? s.publicaly_available_post_id[0] : undefined;
      const usuario = info?.creator_username;
      return { id: String(init.publish_id), link: idPost && usuario ? `https://www.tiktok.com/@${usuario}/video/${idPost}` : undefined, privado: privacidade === 'SELF_ONLY' };
    }
    if (s?.status === 'FAILED') throw new Error(`TikTok: publicacao falhou (${s.fail_reason || 'sem motivo'}).`);
    if (Date.now() > fim) throw new Error('TikTok: demorou demais para processar o video; confira no app se saiu.');
    await esperar(_temposTiktok.intervaloMs);
  }
}
