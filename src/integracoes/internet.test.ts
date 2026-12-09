import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { buscarNaInternet, lerBrave, lerExtracao, lerTavily, provedorDaInternet } from './internet';

const original = { t: config.tavilyApiKey, b: config.braveSearchApiKey, p: config.internetProvedor };
afterEach(() => {
  Object.assign(config, { tavilyApiKey: original.t, braveSearchApiKey: original.b, internetProvedor: original.p });
  vi.unstubAllGlobals();
});

describe('busca na internet', () => {
  it('escolhe o provedor pelas chaves', () => {
    Object.assign(config, { tavilyApiKey: '', braveSearchApiKey: '', internetProvedor: '' });
    expect(provedorDaInternet()).toBeNull();
    Object.assign(config, { braveSearchApiKey: 'b' });
    expect(provedorDaInternet()).toBe('brave');
    Object.assign(config, { tavilyApiKey: 'tvly-x' });
    expect(provedorDaInternet()).toBe('tavily');
    Object.assign(config, { internetProvedor: 'brave' });
    expect(provedorDaInternet()).toBe('brave');
  });

  it('le as respostas do Tavily e do Brave', () => {
    const t = lerTavily({ answer: '', results: [{ title: 'Inmetro', url: 'https://gov.br/x', content: 'texto   longo', published_date: '2026-12-01' }, { title: 'sem link' }] });
    expect(t.resposta).toBeNull();
    expect(t.resultados).toEqual([{ titulo: 'Inmetro', link: 'https://gov.br/x', trecho: 'texto longo', data: '2026-12-01' }]);
    const b = lerBrave({ web: { results: [{ title: '<strong>ML</strong> muda', url: 'https://a', description: 'nova <b>regra</b>' }] } });
    expect(b[0]).toEqual({ titulo: 'ML muda', link: 'https://a', trecho: 'nova regra' });
    const e = lerExtracao({ results: [{ url: 'https://a', raw_content: 'a'.repeat(50) }], failed_results: [{ url: 'https://b' }] }, 10);
    expect(e.paginas[0].texto).toBe('aaaaaaaaaa… [cortado]');
    expect(e.falharam).toEqual(['https://b']);
  });

  it('manda a busca do Tavily com 1 credito, Brasil e periodo', async () => {
    Object.assign(config, { tavilyApiKey: 'tvly-x', braveSearchApiKey: '', internetProvedor: '' });
    const fetchFalso = vi.fn(async () => new Response(JSON.stringify({ results: [{ title: 'A', url: 'https://a', content: 'c' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchFalso);
    const r = await buscarNaInternet({ termo: 'norma inmetro lanterna', dias: 30, sites: ['gov.br'], quantos: 50 });
    expect(r.resultados).toHaveLength(1);
    const [url, init] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.tavily.com/search');
    expect((init.headers as any).Authorization).toBe('Bearer tvly-x');
    expect(JSON.parse(String(init.body))).toMatchObject({ query: 'norma inmetro lanterna', search_depth: 'basic', max_results: 10, country: 'brazil', time_range: 'month', include_domains: ['gov.br'], include_answer: false });
  });

  it('explica chave recusada e limite', async () => {
    Object.assign(config, { tavilyApiKey: 'tvly-x' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: { error: 'Unauthorized' } }), { status: 401 })));
    await expect(buscarNaInternet({ termo: 'x' })).rejects.toThrow(/chave da busca foi recusada/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 432 })));
    await expect(buscarNaInternet({ termo: 'x' })).rejects.toThrow(/limite de buscas/);
  });
});
