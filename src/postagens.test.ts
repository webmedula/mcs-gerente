import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** v1.13.0: postagem no Instagram pelo Telegram, com fetch simulado (Telegram e Meta). */
const pasta = mkdtempSync(join(tmpdir(), 'ig-'));
process.env.INSTAGRAM_TOKEN = 'IGtokenoriginal';
process.env.BASE_URL = 'https://gerente.teste';
process.env.TELEGRAM_BOT_TOKEN = 'bot123';
process.env.TELEGRAM_CHAT_IDS = '42';
process.env.INSTAGRAM_ARQUIVO = join(pasta, 'instagram.json');
process.env.INSTAGRAM_MIDIA_PASTA = join(pasta, 'midia');

const ig = await import('./integracoes/instagram');
const post = await import('./postagens');
const { ferramentasPessoaisAtivas } = await import('./assistant/ferramentasPessoais');
const { ferramentasDoPainel } = await import('./assistant/conversa');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const chamadas: Array<{ url: string; corpo: any; metodo: string }> = [];
let respostaDoStatus = 'FINISHED';

beforeEach(() => {
  chamadas.length = 0;
  respostaDoStatus = 'FINISHED';
  ig._limparInstagram();
  ig._tempos.intervaloMs = 1;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    const metodo = init?.method ?? 'GET';
    let corpo: any = init?.body;
    try { corpo = JSON.parse(corpo); } catch { corpo = corpo ? Object.fromEntries(new URLSearchParams(corpo)) : undefined; }
    chamadas.push({ url, corpo, metodo });
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (url.startsWith('https://api.telegram.org/file/')) return new Response(JPEG, { status: 200 });
    if (url.includes('api.telegram.org/bot')) {
      if (url.endsWith('/getFile')) return ok({ ok: true, result: { file_path: 'photos/a.jpg' } });
      if (url.endsWith('/sendMessage')) return ok({ ok: true, result: { message_id: 777 } });
      return ok({ ok: true, result: true });
    }
    if (url.includes('graph.instagram.com')) {
      if (url.includes('/me?')) return ok({ user_id: '1789', username: 'mcs.oficial' });
      if (url.includes('fields=status_code')) return ok({ status_code: respostaDoStatus });
      if (url.includes('fields=permalink')) return ok({ permalink: 'https://www.instagram.com/p/ABC/' });
      if (url.includes('refresh_access_token')) return ok({ access_token: 'IGtokenrenovado', expires_in: 5184000 });
      if (url.endsWith('/1789/media')) return ok({ id: `c${chamadas.length}` });
      if (url.endsWith('/1789/media_publish')) return ok({ id: 'midia99' });
    }
    throw new Error(`sem rota: ${metodo} ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const doTelegram = (metodo: string) => chamadas.filter((c) => c.url.endsWith(`/${metodo}`));
const daMeta = (trecho: string) => chamadas.filter((c) => c.url.includes('graph.instagram.com') && c.url.includes(trecho));
const foto = (id: string, w = 1080, h = 1080) => ({ message_id: Number(id.replace(/\D/g, '')) || 1, photo: [{ file_id: `${id}p`, width: 90, height: 90 }, { file_id: id, width: w, height: h }] });

describe('regras puras', () => {
  it('le horario de Brasilia e escreve por extenso', () => {
    expect(post.lerQuando('2026-12-11T18:00')!.toISOString()).toBe('2026-12-11T21:00:00.000Z');
    expect(post.lerQuando('amanha')).toBeNull();
    expect(post.quandoPorExtenso('2026-12-11T21:00:00.000Z')).toMatch(/11\/12 as 18:00$/);
  });

  it('proporcao do feed: 4:5 a 1,91:1; story e video passam', () => {
    expect(post.problemaDeProporcao({ tipo: 'foto', largura: 1080, altura: 1350 }, 'feed')).toBeNull();
    expect(post.problemaDeProporcao({ tipo: 'foto', largura: 1080, altura: 1920 }, 'feed')).toMatch(/vertical demais/);
    expect(post.problemaDeProporcao({ tipo: 'foto', largura: 1080, altura: 1920 }, 'story')).toBeNull();
    expect(post.problemaDeProporcao({ tipo: 'foto', largura: 3000, altura: 1000 }, 'feed')).toMatch(/deitada demais/);
  });

  it('pega a maior foto, aceita JPEG como arquivo e recusa PNG', () => {
    expect(post.midiaDaMensagem(foto('A'))).toMatchObject({ fileId: 'A', tipo: 'foto', largura: 1080 });
    expect(post.midiaDaMensagem({ document: { file_id: 'D', mime_type: 'image/jpeg' } })).toMatchObject({ tipo: 'foto' });
    expect(post.midiaDaMensagem({ document: { file_id: 'D', mime_type: 'image/png' } })).toHaveProperty('erro');
    expect(post.midiaDaMensagem({ text: 'oi' })).toBeNull();
  });

  it('erro de token vencido vira explicacao simples', () => {
    expect(ig.explicarErro({ error: { code: 190, message: 'Session expired' } }, 400)).toMatch(/venceu/);
  });

  it('ferramentas do Instagram ligadas, mas fora do chat dos paineis', () => {
    const nomes = ferramentasPessoaisAtivas().ativas.map((f) => f.definicao.name);
    expect(nomes).toContain('instagram_preparar_post');
    expect(nomes).not.toContain('instagram_publicar');
    const painel = ferramentasDoPainel(ferramentasPessoaisAtivas().ativas.map((f) => f.definicao), 'gerente').map((f) => f.name);
    expect(painel.some((n) => n.startsWith('instagram_'))).toBe(false);
  });
});

describe('fluxo pelo Telegram', () => {
  it('previa nao publica; so o botao publica, e avisa com o link', async () => {
    const m = await post.receberMidia('42', foto('F1'));
    expect(m).toHaveProperty('nome');
    const r = await post.prepararPost('42', { legenda: 'Chegou a lanterna nova!' });
    expect(r).toMatchObject({ previaEnviada: true, tipo: 'foto' });
    expect(daMeta('media_publish')).toHaveLength(0);
    expect(doTelegram('sendPhoto')[0].corpo).toMatchObject({ chat_id: '42', photo: 'F1' });
    const previa = doTelegram('sendMessage')[0].corpo;
    expect(previa.text).toContain('Chegou a lanterna nova!');
    expect(previa.text).toContain('@mcs.oficial');
    const botao = previa.reply_markup.inline_keyboard[0][0];
    expect(botao.text).toContain('Publicar');

    await post.tratarBotao({ id: 'cb1', data: botao.callback_data, message: { chat: { id: 42 }, message_id: 777 } });
    const criar = daMeta('/1789/media').find((c) => c.metodo === 'POST' && c.url.endsWith('/media'))!;
    expect(criar.corpo).toMatchObject({ caption: 'Chegou a lanterna nova!', access_token: 'IGtokenoriginal' });
    expect(criar.corpo.image_url).toMatch(/^https:\/\/gerente\.teste\/midia\/[a-f0-9]{32}\.jpg$/);
    expect(daMeta('media_publish')).toHaveLength(1);
    expect(doTelegram('sendMessage').at(-1)!.corpo.text).toContain('https://www.instagram.com/p/ABC/');

    // a foto ja usada nao entra no proximo post, e tocar de novo nao publica duas vezes
    expect(await post.midiasPendentes('42')).toHaveLength(0);
    await post.tratarBotao({ id: 'cb2', data: botao.callback_data, message: { chat: { id: 42 }, message_id: 777 } });
    expect(daMeta('media_publish')).toHaveLength(1);
  });

  it('album vira carrossel; cancelar nao publica', async () => {
    await post.receberMidia('42', foto('G1'));
    await post.receberMidia('42', foto('G2', 1080, 1350));
    const r = await post.prepararPost('42', { legenda: 'Kit' });
    expect(r).toMatchObject({ tipo: 'carrossel', fotosEVideos: 2 });
    expect(doTelegram('sendMediaGroup')[0].corpo.media).toHaveLength(2);
    const cancelar = doTelegram('sendMessage')[0].corpo.reply_markup.inline_keyboard[0][1];
    await post.tratarBotao({ id: 'cb3', data: cancelar.callback_data, message: { chat: { id: 42 }, message_id: 777 } });
    expect(daMeta('/media')).toHaveLength(0);
    expect(await post.midiasPendentes('42')).toHaveLength(2); // as fotos continuam para outro pedido
  });

  it('agendado: o botao so agenda; o relogio publica na hora como carrossel', async () => {
    const quando = new Date(Date.now() + 3 * 86400000);
    const txt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(quando).replace(' ', 'T');
    const r = await post.prepararPost('42', { legenda: 'Promo de sexta', quando: txt });
    expect(r).toMatchObject({ previaEnviada: true, tipo: 'carrossel' });
    const ok = doTelegram('sendMessage')[0].corpo.reply_markup.inline_keyboard[0][0];
    expect(ok.text).toContain('Agendar');
    await post.tratarBotao({ id: 'cb4', data: ok.callback_data, message: { chat: { id: 42 }, message_id: 777 } });
    expect(daMeta('/media')).toHaveLength(0);
    expect((await post.listarPosts() as any).agendados).toHaveLength(1);

    await post.rodarRelogio(Date.now()); // antes da hora: nada
    expect(daMeta('/media')).toHaveLength(0);
    await post.rodarRelogio(quando.getTime() + 30_000);
    const criados = daMeta('/1789/media').filter((c) => c.metodo === 'POST' && c.url.endsWith('/media')).map((c) => c.corpo);
    expect(criados.filter((c) => c.is_carousel_item === 'true')).toHaveLength(2);
    expect(criados.at(-1)).toMatchObject({ media_type: 'CAROUSEL', caption: 'Promo de sexta' });
    expect(daMeta('media_publish')).toHaveLength(1);
    expect((await post.listarPosts() as any).agendados).toHaveLength(0);
  });

  it('sem foto, recusa; horario passado, recusa; foto vertical no feed, recusa', async () => {
    expect(await post.prepararPost('42', { legenda: 'x' })).toHaveProperty('erro');
    await post.receberMidia('42', foto('V1', 1080, 1920));
    expect((await post.prepararPost('42', { legenda: 'x', quando: '2020-01-01T10:00' })).erro).toMatch(/passou/);
    expect((await post.prepararPost('42', { legenda: 'x' })).erro).toMatch(/vertical demais/);
    expect(await post.prepararPost('42', { formato: 'story' })).toMatchObject({ previaEnviada: true, tipo: 'story' });
  });

  it('renova o token do login do Instagram e passa a usar o novo', async () => {
    expect(await ig.renovarTokenSePreciso()).toBe('renovado');
    expect(JSON.parse(readFileSync(join(pasta, 'instagram-token.json'), 'utf8')).token).toBe('IGtokenrenovado');
    expect(await ig.renovarTokenSePreciso()).toBe('nao-precisa');
    await ig.conta();
    expect(daMeta('/me?').at(-1)!.url).toContain('access_token=IGtokenrenovado');
  });
});
