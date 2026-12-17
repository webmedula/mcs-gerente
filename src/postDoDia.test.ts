import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** v1.15.0: post do dia no Instagram, com fetch simulado (analytics, foto do ML, Telegram e Meta). */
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

const ig = await import('./integracoes/instagram');
const post = await import('./postagens');
const pdd = await import('./postDoDia');

/** JPEG minimo com SOF0 de largura x altura. */
function jpeg(largura: number, altura: number): Buffer {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, altura >> 8, altura & 255, largura >> 8, largura & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0]), sof, Buffer.from([0xff, 0xd9])]);
}

const chamadas: Array<{ url: string; corpo: any; metodo: string }> = [];
let anuncios: any[] = [];
const fichas: Record<string, any> = {};

beforeEach(() => {
  chamadas.length = 0;
  ig._limparInstagram();
  ig._tempos.intervaloMs = 1;
  anuncios = [
    { itemId: 'MLB1', titulo: 'Lanterna tatica', unidades30: 50, video: null },
    { itemId: 'MLB2', titulo: 'Tapete pet', unidades30: 80, video: { situacao: 'aprovado' } },
    { itemId: 'MLB3', titulo: 'Sensor TPMS', unidades30: 10, video: null },
  ];
  fichas.MLB1 = { itemId: 'MLB1', titulo: 'Lanterna Tatica LED', status: 'active', fotos: ['https://http2.mlstatic.com/a.webp', 'https://http2.mlstatic.com/alta.jpg'], beneficiosSugeridos: ['Bateria recarregavel', 'Zoom'] };
  fichas.MLB2 = { itemId: 'MLB2', titulo: 'Tapete Higienico', status: 'paused', fotos: [], beneficiosSugeridos: [] };
  fichas.MLB3 = { itemId: 'MLB3', titulo: 'Sensor TPMS', status: 'active', fotos: ['https://http2.mlstatic.com/s.jpg'], beneficiosSugeridos: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    const metodo = init?.method ?? 'GET';
    let corpo: any = init?.body;
    try { corpo = JSON.parse(corpo); } catch { corpo = corpo ? Object.fromEntries(new URLSearchParams(corpo)) : undefined; }
    chamadas.push({ url, corpo, metodo });
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (url.startsWith('https://analytics.teste/api/videos?')) return ok({ anuncios });
    const f = url.match(/analytics\.teste\/api\/videos\/(MLB\d+)\/ficha$/);
    if (f) return ok(fichas[f[1]]);
    if (url.endsWith('/a.jpg')) return new Response(jpeg(1200, 1200), { status: 200 });
    if (url.endsWith('/alta.jpg')) return new Response(jpeg(1080, 1920), { status: 200 }); // vertical demais: fica fora
    if (url.endsWith('/s.jpg')) return new Response(jpeg(1000, 1000), { status: 200 });
    if (url.includes('mlstatic')) return new Response('x', { status: 404 });
    if (url.includes('api.telegram.org/bot')) {
      if (url.endsWith('/sendMessage')) return ok({ ok: true, result: { message_id: 900 } });
      return ok({ ok: true, result: true });
    }
    if (url.includes('graph.instagram.com')) {
      if (url.includes('/me?')) return ok({ user_id: '1789', username: 'mcs.oficial' });
      if (url.includes('fields=status_code')) return ok({ status_code: 'FINISHED' });
      if (url.includes('fields=permalink')) return ok({ permalink: 'https://www.instagram.com/p/DIA/' });
      if (url.endsWith('/1789/media')) return ok({ id: `c${chamadas.length}` });
      if (url.endsWith('/1789/media_publish')) return ok({ id: 'pub1' });
    }
    throw new Error(`sem rota: ${metodo} ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const doTelegram = (metodo: string) => chamadas.filter((c) => c.url.endsWith(`/${metodo}`));

describe('regras puras', () => {
  it('le o tamanho do JPEG', () => {
    expect(pdd.tamanhoDoJpeg(jpeg(1200, 900))).toEqual({ largura: 1200, altura: 900 });
    expect(pdd.tamanhoDoJpeg(Buffer.from('nao'))).toBeNull();
  });

  it('legenda: junta chamada e hashtags sem repetir e sem passar de 30', () => {
    const l = pdd.montarLegenda('Luz forte!\n\n✔️ Zoom #lanterna #MCS', 'Compre no site.', '#mcs #camping');
    expect(l).toBe('Luz forte!\n\n✔️ Zoom\n\nCompre no site.\n\n#lanterna #mcs #camping');
    const muitas = Array.from({ length: 40 }, (_, i) => `#t${i}`).join(' ');
    expect((pdd.montarLegenda(muitas, '', '').match(/#/g) ?? []).length).toBe(30);
  });

  it('fila: mais vendidos primeiro, sem repetir dentro do prazo nem o que ja foi tentado hoje', () => {
    const agora = new Date('2026-12-17T15:00:00Z');
    const linhas = [
      { itemId: 'A', titulo: 'A', unidades30: 5 },
      { itemId: 'B', titulo: 'B', unidades30: 50 },
      { itemId: 'C', titulo: 'C', unidades30: 20 },
      { itemId: 'D', titulo: 'D', unidades30: 30 },
    ];
    const p = (itemId: string, estado: any, criadoEm: string) => ({ id: itemId, chat: '42', estado, formato: 'feed', legenda: '', midias: [], criadoEm, quando: criadoEm, automatico: { itemId, titulo: itemId, modo: 'veto' } }) as any;
    const historico = [
      p('B', 'publicado', '2026-12-01T21:00:00Z'), // 16 dias: ainda dentro dos 30
      p('C', 'cancelado', '2026-12-17T12:00:00Z'), // cancelado hoje: fora so hoje
      p('A', 'publicado', '2026-10-01T21:00:00Z'), // passou do prazo: volta
    ];
    expect(pdd.ordenarFila(linhas, historico, agora, 30).map((l) => l.itemId)).toEqual(['D', 'A']);
    expect(pdd.jaFezHoje(historico, agora)).toBe(true);
    expect(pdd.jaFezHoje(historico, new Date('2026-12-18T15:00:00Z'))).toBe(false);
  });

  it('relogio: prepara entre a hora da previa e a do post, uma vez por dia, so nos dias marcados', () => {
    const o = { hora: 18, horaPrevia: 9, modo: 'veto', dias: [0, 1, 2, 3, 4, 5, 6] };
    const as = (h: number) => new Date(`2026-12-17T${String(h).padStart(2, '0')}:10:00-03:00`);
    expect(pdd.devePreparar(as(8), [], o, false)).toBe(false);
    expect(pdd.devePreparar(as(9), [], o, false)).toBe(true);
    expect(pdd.devePreparar(as(17), [], o, false)).toBe(true);
    expect(pdd.devePreparar(as(18), [], o, false)).toBe(false);
    expect(pdd.devePreparar(as(9), [], o, true)).toBe(false);
    expect(pdd.devePreparar(as(9), [], { ...o, dias: [1] }, false)).toBe(false); // 17/12/2026 e quinta
    expect(pdd.devePreparar(as(9), [], { ...o, modo: 'automatico' }, false)).toBe(false); // automatico: 1 h antes
    expect(pdd.devePreparar(as(17), [], { ...o, modo: 'automatico' }, false)).toBe(true);
    expect(pdd.devePreparar(as(9), [], { ...o, hora: -1 }, false)).toBe(false);
  });
});

describe('fluxo (modo veto)', () => {
  it('pula o pausado, usa so as fotos boas, agenda sozinho e manda previa com Trocar/Cancelar', async () => {
    pdd.startPostDoDia();
    const r = await pdd.prepararPostDoDia({ quando: new Date(Date.now() + 6 * 3600000) });
    expect(r).toMatchObject({ preparado: true, itemId: 'MLB1', tipo: 'foto', modo: 'veto', legendaPorIa: false });
    expect((r.pulados as string[])[0]).toMatch(/paused/);
    // a .webp vira .jpg; a foto vertical demais fica fora
    expect(chamadas.some((c) => c.url.endsWith('/a.jpg'))).toBe(true);
    const previa = doTelegram('sendMessage')[0].corpo;
    expect(previa.text).toContain('Post do dia');
    expect(previa.text).toContain('Bateria recarregavel');
    expect(previa.text).toContain('mcs.ind.br');
    expect(doTelegram('sendPhoto')[0].corpo.photo).toMatch(/^https:\/\/gerente\.teste\/midia\/[a-f0-9]{32}\.jpg$/);
    const [trocar, cancelar] = previa.reply_markup.inline_keyboard[0];
    expect(trocar.text).toContain('Trocar');
    expect((await post.listarPosts() as any).agendados).toHaveLength(1);

    // Trocar: cancela este e prepara o proximo (MLB3), tambem agendado
    await post.tratarBotao({ id: 'cb1', data: trocar.callback_data, message: { chat: { id: 42 }, message_id: 900 } });
    const agendados = (await post.listarPosts() as any).agendados;
    expect(agendados).toHaveLength(1);
    expect(agendados[0].postDoDia).toBe('Sensor TPMS');

    // Cancelar o novo: nada agendado, nada publicado
    const novo = doTelegram('sendMessage').filter((c) => c.corpo.reply_markup).at(-1)!.corpo.reply_markup.inline_keyboard[0][1];
    await post.tratarBotao({ id: 'cb2', data: novo.callback_data, message: { chat: { id: 42 }, message_id: 900 } });
    expect((await post.listarPosts() as any).agendados).toHaveLength(0);
    expect(chamadas.filter((c) => c.url.includes('media_publish'))).toHaveLength(0);
    expect(cancelar.text).toContain('Cancelar');
  });

  it('o relogio publica o post do dia na hora', async () => {
    anuncios = [{ itemId: 'MLB9', titulo: 'Kit', unidades30: 3, video: null }];
    fichas.MLB9 = { itemId: 'MLB9', titulo: 'Kit Ferramentas', status: 'active', fotos: ['https://http2.mlstatic.com/s.jpg'], beneficiosSugeridos: [] };
    const r = await pdd.prepararPostDoDia({ quando: new Date(Date.now() + 3600000) });
    expect(r).toMatchObject({ preparado: true, itemId: 'MLB9' });
    await post.rodarRelogio(Date.now() + 2 * 3600000);
    expect(chamadas.filter((c) => c.url.includes('media_publish'))).toHaveLength(1);
    expect(doTelegram('sendMessage').at(-1)!.corpo.text).toContain('https://www.instagram.com/p/DIA/');
  });
});
