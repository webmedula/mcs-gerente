import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** v1.16.0: post do dia com produto do site, em video, em 4 redes. fetch simulado; video montado e trocado por bytes falsos. */
const pasta = mkdtempSync(join(tmpdir(), 'pdd-'));
process.env.INSTAGRAM_TOKEN = 'IGtoken';
process.env.BASE_URL = 'https://gerente.teste';
process.env.TELEGRAM_BOT_TOKEN = 'bot123';
process.env.TELEGRAM_CHAT_IDS = '42';
process.env.INSTAGRAM_ARQUIVO = join(pasta, 'instagram.json');
process.env.INSTAGRAM_MIDIA_PASTA = join(pasta, 'midia');
process.env.ANALYTICS_BASE_URL = 'https://analytics.teste';
process.env.ANALYTICS_API_KEY = 'chave';
process.env.ANTHROPIC_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';
process.env.SITE_BASE_URL = 'https://site.teste';
process.env.FACEBOOK_PAGE_TOKEN = 'EAApagina';
process.env.FACEBOOK_PAGE_ID = '555';
process.env.TIKTOK_CLIENT_KEY = 'tk';
process.env.TIKTOK_CLIENT_SECRET = 'ts';
process.env.TIKTOK_ARQUIVO = join(pasta, 'tiktok.json');
process.env.YOUTUBE_CLIENT_ID = 'yc';
process.env.YOUTUBE_CLIENT_SECRET = 'ys';
process.env.YOUTUBE_ARQUIVO = join(pasta, 'youtube.json');

vi.mock('./videoDoPost', async (orig) => ({ ...(await orig<any>()), gerarVideo: vi.fn(async () => Buffer.from('MP4-FALSO-GERADO')) }));

// tokens ja "logados" (o login de verdade e no navegador)
mkdirSync(pasta, { recursive: true });
const futuro = Date.now() + 86400000;
writeFileSync(join(pasta, 'tiktok.json'), JSON.stringify({ accessToken: 'act', refreshToken: 'rft', venceEm: futuro, guardadoEm: 'x' }));
writeFileSync(join(pasta, 'youtube.json'), JSON.stringify({ accessToken: 'yat', refreshToken: 'yrt', venceEm: futuro, guardadoEm: 'x' }));

const ig = await import('./integracoes/instagram');
const tt = await import('./integracoes/tiktok');
const post = await import('./postagens');
const pdd = await import('./postDoDia');
const video = await import('./videoDoPost');

const chamadas: Array<{ url: string; corpo: any; metodo: string }> = [];
let catalogo: any[] = [];
const produtos: Record<string, any> = {};
let videoDoAnalytics: any = null;
let falhaTiktok = false;

const prod = (codigo: string, extra: any = {}) => ({
  codigo, nome: `Produto ${codigo}`, imagens: [`/media/${codigo}-1.jpg`], preco: 35.99, precoPix: 34.91, compravel: true,
  disponibilidade: { faixa: 'disponivel' }, descricao: 'Bom produto\n- Antichama\n- Resiste ao sol', ...extra,
});

beforeEach(() => {
  chamadas.length = 0;
  ig._limparInstagram();
  ig._tempos.intervaloMs = 1;
  tt._temposTiktok.intervaloMs = 1;
  videoDoAnalytics = null;
  falhaTiktok = false;
  catalogo = [prod('A1'), prod('B2', { lancamento: true }), prod('C3', { compravel: false }), prod('D4', { imagens: [] })];
  for (const p of catalogo) produtos[p.codigo] = p;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    const metodo = init?.method ?? 'GET';
    let corpo: any = init?.body;
    if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = Object.fromEntries(new URLSearchParams(corpo)); } }
    chamadas.push({ url, corpo, metodo });
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (url.startsWith('https://site.teste/api/catalogo')) return ok({ itens: catalogo, paginas: 1 });
    const pr = url.match(/site\.teste\/api\/produtos\/(.+)$/);
    if (pr) return produtos[decodeURIComponent(pr[1])] ? ok({ produto: produtos[decodeURIComponent(pr[1])] }) : new Response('{}', { status: 404 });
    if (url.startsWith('https://site.teste/media/')) return new Response(Buffer.alloc(2000, 1), { status: 200 });
    if (url === 'https://analytics.teste/api/vitrine-b2b/anuncios') return ok({ itens: [{ sku: 'B2', itemId: 'MLB22', fotos: ['https://http2.mlstatic.com/b2-grande.jpg'] }] });
    if (url === 'https://analytics.teste/api/videos/MLB22') return ok(videoDoAnalytics);
    if (url === 'https://analytics.teste/api/videos/MLB22/arquivo') return new Response(Buffer.from('MP4-DA-ABA-VIDEOS'), { status: 200 });
    if (url.includes('mlstatic.com')) return new Response(Buffer.alloc(3000, 2), { status: 200 });
    if (url.includes('api.telegram.org/bot')) {
      if (url.endsWith('/sendMessage')) return ok({ ok: true, result: { message_id: 900 } });
      return ok({ ok: true, result: true });
    }
    if (url.includes('graph.instagram.com')) {
      if (url.includes('/me?')) return ok({ user_id: '1789', username: 'mcs.oficial' });
      if (url.includes('fields=status_code')) return ok({ status_code: 'FINISHED' });
      if (url.includes('fields=permalink')) return ok({ permalink: 'https://www.instagram.com/reel/DIA/' });
      if (url.endsWith('/1789/media')) return ok({ id: 'c1' });
      if (url.endsWith('/1789/media_publish')) return ok({ id: 'pub1' });
    }
    if (url.includes('graph.facebook.com')) {
      if (url.endsWith('/555/videos')) return ok({ id: 'fbv1' });
      if (url.includes('/fbv1?')) return ok({ permalink_url: '/mcs/videos/fbv1/' });
    }
    if (url.startsWith('https://open.tiktokapis.com')) {
      if (url.endsWith('/creator_info/query/')) return ok({ data: { privacy_level_options: ['SELF_ONLY'], creator_username: 'mcs' }, error: { code: 'ok' } });
      if (url.endsWith('/video/init/')) return falhaTiktok ? ok({ error: { code: 'spam_risk_too_many_posts', message: 'x' } }) : ok({ data: { publish_id: 'p1', upload_url: 'https://upload.tiktok.teste/u1' }, error: { code: 'ok' } });
      if (url.endsWith('/status/fetch/')) return ok({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] }, error: { code: 'ok' } });
    }
    if (url === 'https://upload.tiktok.teste/u1') return new Response('', { status: 201 });
    if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) return new Response('{}', { status: 200, headers: { location: 'https://upload.youtube.teste/s1' } });
    if (url === 'https://upload.youtube.teste/s1') return ok({ id: 'yt1', status: { privacyStatus: 'private' } });
    throw new Error(`sem rota: ${metodo} ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const doTelegram = (metodo: string) => chamadas.filter((c) => c.url.endsWith(`/${metodo}`));

describe('regras puras', () => {
  it('fila: so o que esta a venda com foto; nunca postado primeiro, lancamento na frente; sem repetir', () => {
    const agora = new Date('2026-12-29T15:00:00Z');
    expect(pdd.ordenarFila(catalogo, [], agora, 30).map((p) => p.codigo)).toEqual(['B2', 'A1']);
    const p = (codigo: string, estado: any, criadoEm: string) => ({ id: codigo, chat: '42', estado, formato: 'feed', legenda: '', midias: [], criadoEm, quando: criadoEm, automatico: { codigo, titulo: codigo, modo: 'veto' } }) as any;
    expect(pdd.ordenarFila(catalogo, [p('B2', 'publicado', '2026-12-20T21:00:00Z')], agora, 30).map((x) => x.codigo)).toEqual(['A1']);
    const velhos = [p('A1', 'publicado', '2026-10-20T21:00:00Z'), p('B2', 'publicado', '2026-10-01T21:00:00Z')];
    expect(pdd.ordenarFila(catalogo, velhos, agora, 30).map((x) => x.codigo)).toEqual(['B2', 'A1']);
    expect(pdd.ordenarFila(catalogo, [p('B2', 'cancelado', '2026-12-29T12:00:00Z')], agora, 30).map((x) => x.codigo)).toEqual(['A1']);
  });

  it('preco e legendas de cada rede', () => {
    expect(pdd.textoDoPreco({ preco: 1234.5, precoPix: 1197.47 })).toBe('R$ 1.234,50, ou R$ 1.197,47 no Pix');
    expect(pdd.textoDoPreco({ preco: 35.99, precoPix: 34.91 }, true)).toBe('R$ 35,99  •  Pix R$ 34,91');
    const l = pdd.montarLegendas('Fio solto? ⚡\n\n🔥 Antichama #fitaisolante', prod('MCSFI20') as any, 'https://mcs.ind.br/produto/MCSFI20', { chamada: 'Compre no site mcs.ind.br ou pelo WhatsApp.', hashtags: '#mcs' });
    expect(l.legendas.instagram).toContain('💰 R$ 35,99, ou R$ 34,91 no Pix');
    expect(l.legendas.instagram).toContain('mcs.ind.br (link na bio)');
    expect(l.legendas.instagram).not.toContain('https://');
    expect(l.legendas.instagram.endsWith('#fitaisolante #mcs')).toBe(true);
    expect(l.legendas.facebook).toContain('👉 https://mcs.ind.br/produto/MCSFI20');
    expect(l.legendas.youtube).toContain('Compre: https://mcs.ind.br/produto/MCSFI20');
    expect(l.legendas.youtube).toContain('#shorts');
    expect(l.legendas.tiktok).toBe('Fio solto? ⚡ R$ 35,99, ou R$ 34,91 no Pix no site mcs.ind.br 🛒 #fitaisolante #mcs');
    expect(l.youtubeTitulo).toBe('Produto MCSFI20 #Shorts');
    expect(l.tags).toEqual(['fitaisolante', 'mcs']);
  });

  it('texto sem IA usa as caracteristicas da descricao', () => {
    expect(pdd.textoSimples(prod('X') as any)).toBe('Produto X\n\n✔️ Antichama\n✔️ Resiste ao sol');
  });

  it('quebra o nome do video em ate 3 linhas', () => {
    expect(video.quebrarLinhas('Kit 10 Rolos Fita Isolante Antichama 19mm X 20 Metros Preta Preto')).toEqual(['Kit 10 Rolos Fita Isolante', 'Antichama 19mm X 20 Metros', 'Preta Preto']);
    expect(video.quebrarLinhas('a '.repeat(60), 10, 2)[1].endsWith('…')).toBe(true);
  });

  it('montagem: um fade por troca e audio mudo do tamanho do video', () => {
    const a = video.argsDaMontagem('b.png', ['f1.png', 'f2.png'], 'fim.png', 3, 'v.mp4');
    const filtro = a[a.indexOf('-filter_complex') + 1];
    expect(filtro.match(/xfade/g)).toHaveLength(2);
    expect(a).toContain('8.00');
  });

  it('relogio: entre a previa e o post, uma vez por dia', () => {
    const o = { hora: 18, horaPrevia: 9, modo: 'veto', dias: [0, 1, 2, 3, 4, 5, 6] };
    const as = (h: number) => new Date(`2026-12-29T${String(h).padStart(2, '0')}:10:00-03:00`);
    expect(pdd.devePreparar(as(8), [], o, false)).toBe(false);
    expect(pdd.devePreparar(as(9), [], o, false)).toBe(true);
    expect(pdd.devePreparar(as(18), [], o, false)).toBe(false);
    expect(pdd.devePreparar(as(9), [], o, true)).toBe(false);
  });
});

describe('fluxo', () => {
  it('todas as 4 redes ligadas', () => {
    expect(pdd.redesAtivas()).toEqual(['instagram', 'facebook', 'tiktok', 'youtube']);
  });

  it('prepara com video das fotos MAIORES do anuncio, agenda e publica nas 4 redes', async () => {
    pdd.startPostDoDia();
    const r = await pdd.prepararPostDoDia({ quando: new Date(Date.now() + 3600000) });
    expect(r).toMatchObject({ preparado: true, codigo: 'B2', video: 'montado com as fotos', link: 'https://site.teste/produto/B2', redes: ['Instagram', 'Facebook', 'TikTok', 'YouTube'] });
    expect(chamadas.some((c) => c.url.includes('b2-grande.jpg'))).toBe(true);
    expect((video.gerarVideo as any).mock.calls.at(-1)[0]).toMatchObject({ nome: 'Produto B2', preco: 'R$ 35,99  •  Pix R$ 34,91', site: 'site.teste' });
    const previa = doTelegram('sendMessage')[0].corpo;
    expect(previa.text).toContain('Post do dia: Produto B2');
    expect(previa.text).toContain('Redes: Instagram, Facebook, TikTok, YouTube');
    expect(doTelegram('sendVideo')[0].corpo.video).toMatch(/^https:\/\/gerente\.teste\/midia\/[a-f0-9]{32}\.mp4$/);

    await post.rodarRelogio(Date.now() + 2 * 3600000);
    const reels = chamadas.find((c) => c.url.endsWith('/1789/media'))!;
    expect(reels.corpo).toMatchObject({ media_type: 'REELS' });
    expect(reels.corpo.caption).toContain('link na bio');
    const fb = chamadas.find((c) => c.url.endsWith('/555/videos'))!;
    expect(fb.corpo.description).toContain('https://site.teste/produto/B2');
    expect(fb.corpo.file_url).toBe(reels.corpo.video_url);
    const init = chamadas.find((c) => c.url.endsWith('/video/init/'))!;
    expect(init.corpo.post_info.privacy_level).toBe('SELF_ONLY');
    expect(init.corpo.source_info).toMatchObject({ source: 'FILE_UPLOAD', video_size: 16, total_chunk_count: 1 });
    const yt = chamadas.find((c) => c.url.startsWith('https://www.googleapis.com/upload/youtube'))!;
    expect(yt.corpo.snippet.title).toBe('Produto B2 #Shorts');
    const aviso = doTelegram('sendMessage').at(-1)!.corpo.text;
    expect(aviso).toContain('Post do dia publicado');
    expect(aviso).toContain('✅ Instagram: https://www.instagram.com/reel/DIA/');
    expect(aviso).toContain('✅ Facebook: https://www.facebook.com/mcs/videos/fbv1/');
    expect(aviso).toContain('✅ TikTok (privado');
    expect(aviso).toContain('✅ YouTube (privado ate a rede aprovar o app): https://www.youtube.com/shorts/yt1');
  });

  it('usa o video aprovado da aba Videos; uma rede que falha nao derruba as outras', async () => {
    videoDoAnalytics = { situacao: 'aprovado' };
    falhaTiktok = true;
    const r = await pdd.prepararPostDoDia({ codigo: 'B2', quando: new Date(Date.now() + 3600000) });
    expect(r).toMatchObject({ preparado: true, video: 'da aba Videos (aprovado)' });
    await post.rodarRelogio(Date.now() + 2 * 3600000);
    const aviso = doTelegram('sendMessage').at(-1)!.corpo.text;
    expect(aviso).toContain('❌ TikTok: TikTok: limite de posts do dia');
    expect(aviso).toContain('✅ YouTube');
  });

  it('Cancelar no modo veto: nada sai', async () => {
    await pdd.prepararPostDoDia({ codigo: 'A1', quando: new Date(Date.now() + 3600000) });
    const cancelar = doTelegram('sendMessage')[0].corpo.reply_markup.inline_keyboard[0][1];
    await post.tratarBotao({ id: 'cb', data: cancelar.callback_data, message: { chat: { id: 42 }, message_id: 900 } });
    chamadas.length = 0;
    await post.rodarRelogio(Date.now() + 2 * 3600000);
    expect(chamadas.filter((c) => !c.url.includes('telegram'))).toHaveLength(0);
  });
});
