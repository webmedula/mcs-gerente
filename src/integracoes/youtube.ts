import { config } from '../config';
import { CofreDeToken, TokenOauth } from './tokensOauth';

/**
 * YOUTUBE SHORTS (v1.16.0) — YouTube Data API v3, videos.insert (envio retomavel).
 *
 * Setup (uma vez): projeto no Google Cloud com a "YouTube Data API v3" ligada, tela de consentimento OAuth (externo,
 * com o e-mail do dono como usuario de teste) e um "ID do cliente OAuth" do tipo Aplicativo da Web com a URI de
 * redirecionamento BASE_URL/oauth/youtube/volta. YOUTUBE_CLIENT_ID e YOUTUBE_CLIENT_SECRET no Easypanel; o dono entra
 * uma vez em BASE_URL/oauth/youtube/entrar?key=SERVICE_API_KEY com a conta do canal.
 *
 * Video vertical de ate 3 min vira Short sozinho. Projeto do Google ainda NAO auditado: o YouTube deixa o video
 * travado como privado. Para publico, pedir a auditoria (formulario "YouTube API Services - Audit and Quota Extension").
 * Cota padrao: 10.000 unidades/dia; cada envio gasta ~1.600, entao 1 post por dia sobra.
 */

export const youtubeRedirect = () => `${config.baseUrl}/oauth/youtube/volta`;

export function youtubeConfigurado(): boolean {
  return !!config.youtubeClientId && !!config.youtubeClientSecret && !!config.baseUrl;
}

async function pedirToken(params: Record<string, string>): Promise<TokenOauth> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.youtubeClientId, client_secret: config.youtubeClientSecret, ...params }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error(`YouTube: login recusado (${j?.error_description || j?.error || `HTTP ${res.status}`}).`);
  return { accessToken: j.access_token, refreshToken: j.refresh_token, venceEm: Date.now() + Number(j.expires_in ?? 3600) * 1000, guardadoEm: new Date().toISOString() };
}

export const cofreYoutube = new CofreDeToken(() => config.youtubeArquivo, 'YouTube', (refresh) => pedirToken({ grant_type: 'refresh_token', refresh_token: refresh }));

export function urlDeEntradaYoutube(estado: string): string {
  const q = new URLSearchParams({
    client_id: config.youtubeClientId, redirect_uri: youtubeRedirect(), response_type: 'code', access_type: 'offline', prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly', state: estado,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function concluirEntradaYoutube(code: string): Promise<void> {
  const t = await pedirToken({ grant_type: 'authorization_code', code, redirect_uri: youtubeRedirect() });
  if (!t.refreshToken) throw new Error('YouTube: o Google nao devolveu o refresh token. Remova o acesso do app na conta Google e entre de novo.');
  try {
    const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${t.accessToken}` }, signal: AbortSignal.timeout(20000) });
    const j: any = await res.json().catch(() => null);
    t.conta = j?.items?.[0]?.snippet?.title;
  } catch { /* so o nome do canal */ }
  await cofreYoutube.gravar(t);
}

function explicar(j: any, status: number): string {
  const e = j?.error;
  const motivo = e?.errors?.[0]?.reason;
  if (motivo === 'quotaExceeded') return 'cota diaria da API do YouTube acabou. Tente amanha.';
  if (motivo === 'uploadLimitExceeded') return 'o canal passou do limite de envios do dia.';
  if (status === 401) return 'acesso recusado. Entre de novo em /oauth/youtube/entrar.';
  return e?.message || `HTTP ${status}`;
}

/** Publica o Short. titulo ate 100 caracteres, descricao ate 5000. */
export async function publicarNoYoutube(video: Buffer, titulo: string, descricao: string, tags: string[] = []): Promise<{ id: string; link: string; privacidade: string }> {
  const token = await cofreYoutube.token();
  const meta = {
    snippet: { title: titulo.replace(/[<>]/g, '').slice(0, 100), description: descricao.replace(/[<>]/g, '').slice(0, 5000), tags: tags.slice(0, 15), categoryId: '22' },
    status: { privacyStatus: config.youtubePrivacidade, selfDeclaredMadeForKids: false },
  };
  const ini = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(video.length) },
    body: JSON.stringify(meta),
    signal: AbortSignal.timeout(30000),
  });
  const destino = ini.headers.get('location');
  if (!ini.ok || !destino) throw new Error(`YouTube: ${explicar(await ini.json().catch(() => null), ini.status)}`);
  const up = await fetch(destino, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-length': String(video.length) }, body: video, signal: AbortSignal.timeout(180000) });
  const j: any = await up.json().catch(() => null);
  if (!up.ok || !j?.id) throw new Error(`YouTube: ${explicar(j, up.status)}`);
  return { id: String(j.id), link: `https://www.youtube.com/shorts/${j.id}`, privacidade: j?.status?.privacyStatus ?? config.youtubePrivacidade };
}
