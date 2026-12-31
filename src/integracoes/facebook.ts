import { config } from '../config';

/**
 * FACEBOOK — PAGINA (v1.16.0). Graph API: video na pagina (/{page}/videos com file_url publico).
 *
 * Setup: no mesmo app da Meta do Instagram, permissao pages_manage_posts + pages_read_engagement; token de PAGINA
 * (de preferencia de um usuario do sistema do Gerenciador de Negocios, que nao vence) em FACEBOOK_PAGE_TOKEN e o id da
 * pagina em FACEBOOK_PAGE_ID. A Meta busca o video em BASE_URL/midia/<nome>, como no Instagram.
 */

const base = () => `https://graph.facebook.com/${config.instagramApiVersion}`;

export function facebookConfigurado(): boolean {
  return !!config.facebookPageToken && !!config.facebookPageId && !!config.baseUrl;
}

async function api(metodo: 'GET' | 'POST', caminho: string, params: Record<string, string> = {}): Promise<any> {
  const corpo = new URLSearchParams({ ...params, access_token: config.facebookPageToken });
  const url = `${base()}${caminho}`;
  const res = await fetch(metodo === 'GET' ? `${url}${url.includes('?') ? '&' : '?'}${corpo}` : url, {
    method: metodo,
    headers: metodo === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
    body: metodo === 'POST' ? corpo.toString() : undefined,
    signal: AbortSignal.timeout(120000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || j?.error) {
    const e = j?.error;
    const msg = e?.error_user_msg || e?.message || `HTTP ${res.status}`;
    if (e?.code === 190) throw new Error(`Facebook: o token da pagina venceu ou foi revogado (${msg}). Troque FACEBOOK_PAGE_TOKEN.`);
    if (e?.code === 200 || e?.code === 10) throw new Error(`Facebook: o token nao pode postar na pagina (${msg}). Precisa de pages_manage_posts.`);
    throw new Error(`Facebook: ${msg}`);
  }
  return j;
}

export async function publicarNoFacebook(urlDoVideo: string, texto: string, titulo: string): Promise<{ id: string; link?: string }> {
  const r = await api('POST', `/${config.facebookPageId}/videos`, { file_url: urlDoVideo, description: texto.slice(0, 5000), title: titulo.slice(0, 255) });
  const id = String(r.id);
  const link = await api('GET', `/${id}?fields=permalink_url`).then((j) => (j?.permalink_url ? (String(j.permalink_url).startsWith('http') ? j.permalink_url : `https://www.facebook.com${j.permalink_url}`) : undefined)).catch(() => undefined);
  return { id, link };
}

export async function estadoDoFacebook(): Promise<Record<string, unknown>> {
  if (!facebookConfigurado()) return { configurado: false, falta: ['FACEBOOK_PAGE_TOKEN', 'FACEBOOK_PAGE_ID'].filter((k) => !(k === 'FACEBOOK_PAGE_TOKEN' ? config.facebookPageToken : config.facebookPageId)) };
  const p = await api('GET', `/${config.facebookPageId}?fields=name`).catch((err: any) => ({ erro: err?.message }));
  return { configurado: true, pagina: p?.name, erro: p?.erro };
}
