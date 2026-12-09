import { config } from '../config';

/**
 * BUSCA NA INTERNET (v1.14.0).
 *
 * O Gerente so via os sistemas da MCS e as fontes de produto do ml-analytics. Aqui ele ganha a web em geral,
 * por API oficial de busca (nada de raspar o Google):
 * - Tavily (padrao, escolhido pelo dono em 2026-12-09): plano gratis de 1.000 creditos por mes, sem cartao.
 *   Busca basica = 1 credito; ler paginas = 1 credito a cada 5 links. Chave "tvly-..." em TAVILY_API_KEY.
 * - Brave Search (reserva): BRAVE_SEARCH_API_KEY. So busca (ler pagina nao existe nela).
 * Com as duas chaves, vale INTERNET_PROVEDOR (tavily | brave); sem ele, Tavily.
 *
 * So no Telegram (o dono), para os creditos gratis nao acabarem com o chat dos paineis.
 */

export interface ResultadoDaBusca {
  titulo: string;
  link: string;
  trecho: string;
  data?: string;
}

export type Provedor = 'tavily' | 'brave';

export function provedorDaInternet(): Provedor | null {
  const tem = { tavily: !!config.tavilyApiKey, brave: !!config.braveSearchApiKey };
  const pedido = config.internetProvedor;
  if (pedido === 'brave' && tem.brave) return 'brave';
  if (pedido === 'tavily' && tem.tavily) return 'tavily';
  if (tem.tavily) return 'tavily';
  if (tem.brave) return 'brave';
  return null;
}

export const internetConfigurada = () => provedorDaInternet() !== null;

const corta = (t: unknown, n: number) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** Resposta do Tavily /search -> lista limpa. Pura. */
export function lerTavily(j: any, maxTrecho = 500): { resposta: string | null; resultados: ResultadoDaBusca[] } {
  const resultados = (Array.isArray(j?.results) ? j.results : [])
    .filter((r: any) => r?.url)
    .map((r: any) => ({ titulo: corta(r.title, 160), link: String(r.url), trecho: corta(r.content, maxTrecho), ...(r.published_date ? { data: String(r.published_date) } : {}) }));
  return { resposta: typeof j?.answer === 'string' && j.answer.trim() ? j.answer.trim() : null, resultados };
}

/** Resposta do Brave /web/search -> lista limpa. Pura. */
export function lerBrave(j: any, maxTrecho = 500): ResultadoDaBusca[] {
  const semTag = (s: unknown) => String(s ?? '').replace(/<[^>]+>/g, '');
  return (Array.isArray(j?.web?.results) ? j.web.results : [])
    .filter((r: any) => r?.url)
    .map((r: any) => ({ titulo: corta(semTag(r.title), 160), link: String(r.url), trecho: corta(semTag(r.description), maxTrecho), ...(r.age ? { data: String(r.age) } : {}) }));
}

async function pedir(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const texto = await res.text();
  let j: any = null;
  try {
    j = JSON.parse(texto);
  } catch {
    /* fica null */
  }
  if (!res.ok) {
    const motivo = j?.detail?.error || j?.error?.detail || j?.message || texto.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error(`a chave da busca foi recusada (${res.status}): ${motivo}`);
    if (res.status === 429 || res.status === 432 || res.status === 433) throw new Error(`limite de buscas atingido (${res.status}): ${motivo}`);
    throw new Error(`a busca respondeu ${res.status}: ${motivo}`);
  }
  if (j == null) throw new Error('a busca devolveu algo que nao e JSON');
  return j;
}

export interface Busca {
  termo: string;
  /** 'noticias' = so noticias recentes. */
  tipo?: 'geral' | 'noticias';
  quantos?: number;
  /** Ultimos N dias (vira dia/semana/mes/ano: time_range no Tavily, freshness no Brave). */
  dias?: number;
  /** So nestes sites (ex.: ["gov.br"]). */
  sites?: string[];
}

export async function buscarNaInternet(b: Busca): Promise<{ provedor: Provedor; termo: string; resposta: string | null; resultados: ResultadoDaBusca[] }> {
  const provedor = provedorDaInternet();
  if (!provedor) throw new Error('busca na internet nao configurada (falta TAVILY_API_KEY)');
  const termo = corta(b.termo, 380);
  const quantos = Math.max(1, Math.min(10, Math.trunc(Number(b.quantos) || 5)));
  const sites = (b.sites || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 10);

  if (provedor === 'tavily') {
    const corpo: Record<string, unknown> = {
      query: termo,
      search_depth: 'basic', // 1 credito (advanced gasta 2)
      max_results: quantos,
      include_answer: false, // o proprio Gerente resume; nao gastar
      topic: b.tipo === 'noticias' ? 'news' : 'general',
    };
    if (b.tipo !== 'noticias') corpo.country = 'brazil';
    if (b.dias) corpo.time_range = b.dias <= 1 ? 'day' : b.dias <= 7 ? 'week' : b.dias <= 31 ? 'month' : 'year';
    if (sites.length) corpo.include_domains = sites;
    const j = await pedir('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.tavilyApiKey}` },
      body: JSON.stringify(corpo),
    });
    return { provedor, termo, ...lerTavily(j) };
  }

  const q = sites.length ? `${termo} ${sites.map((s) => `site:${s}`).join(' OR ')}` : termo;
  const params = new URLSearchParams({ q, count: String(quantos), country: 'BR', search_lang: 'pt-br' });
  if (b.dias) params.set('freshness', b.dias <= 1 ? 'pd' : b.dias <= 7 ? 'pw' : b.dias <= 31 ? 'pm' : 'py');
  const caminho = b.tipo === 'noticias' ? 'news' : 'web';
  const j = await pedir(`https://api.search.brave.com/res/v1/${caminho}/search?${params}`, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': config.braveSearchApiKey },
  });
  const resultados = caminho === 'news' ? lerBrave({ web: { results: j?.results } }) : lerBrave(j);
  return { provedor, termo, resposta: null, resultados };
}

/** Le o texto de ate 3 paginas (so Tavily). Corta cada uma para caber no contexto. */
export async function lerPaginasDaInternet(links: string[], maxPorPagina = 4000): Promise<{ paginas: Array<{ link: string; texto: string }>; falharam: string[] }> {
  const provedor = provedorDaInternet();
  if (provedor !== 'tavily') throw new Error('ler pagina so funciona com o Tavily (falta TAVILY_API_KEY)');
  const validos = links.map((l) => String(l).trim()).filter((l) => /^https?:\/\//i.test(l)).slice(0, 3);
  if (!validos.length) throw new Error('mande o link completo (comecando com https://)');
  const j = await pedir('https://api.tavily.com/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.tavilyApiKey}` },
    body: JSON.stringify({ urls: validos, extract_depth: 'basic' }),
  });
  return lerExtracao(j, maxPorPagina);
}

/** Resposta do Tavily /extract -> texto de cada pagina. Pura. */
export function lerExtracao(j: any, maxPorPagina = 4000): { paginas: Array<{ link: string; texto: string }>; falharam: string[] } {
  const paginas = (Array.isArray(j?.results) ? j.results : [])
    .filter((r: any) => r?.url)
    .map((r: any) => {
      const t = String(r.raw_content ?? r.content ?? '').replace(/\n{3,}/g, '\n\n').trim();
      return { link: String(r.url), texto: t.length > maxPorPagina ? `${t.slice(0, maxPorPagina)}… [cortado]` : t };
    });
  const falharam = (Array.isArray(j?.failed_results) ? j.failed_results : []).map((f: any) => String(f?.url ?? f)).filter(Boolean);
  return { paginas, falharam };
}
