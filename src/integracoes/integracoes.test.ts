import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** v1.9.0: Google Agenda, Notion e memoria de longo prazo com fetch simulado. */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = Buffer.from(JSON.stringify({ client_email: 'gerente@proj.iam.gserviceaccount.com', private_key: pem.replace(/\n/g, '\\n') })).toString('base64');
process.env.GOOGLE_AGENDA_ID = 'dono@mcs.ind.br';
process.env.MEMORIA_ARQUIVO = join(mkdtempSync(join(tmpdir(), 'mem-')), 'memoria.json');

const g = await import('./google');
const n = await import('./notion');
const mem = await import('../assistant/memoriaLonga');
const { config } = await import('../config');
const { sistema } = await import('../assistant/conversa');
const { ferramentasPessoaisAtivas } = await import('../assistant/ferramentasPessoais');
const { textoDaAgenda } = await import('../agendaDoDia');

type R = { status?: number; corpo?: unknown };
let rotas: Record<string, R | ((init: any, url: string) => R)> = {};
const chamadas: Array<{ url: string; init: any }> = [];

beforeEach(() => {
  rotas = {};
  chamadas.length = 0;
  g._limparTokenGoogle();
  mem._limparMemoriaLonga();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    chamadas.push({ url, init });
    const chave = Object.keys(rotas).find((k) => `${init?.method ?? 'GET'} ${url}`.startsWith(k));
    if (!chave) throw new Error(`sem rota: ${init?.method ?? 'GET'} ${url}`);
    const r = rotas[chave];
    const res = typeof r === 'function' ? r(init, url) : r;
    return new Response(res.status === 204 ? null : JSON.stringify(res.corpo ?? {}), { status: res.status ?? 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const AG = 'https://www.googleapis.com/calendar/v3/calendars/dono%40mcs.ind.br';
function comToken() {
  rotas['POST https://oauth2.googleapis.com/token'] = { corpo: { access_token: 'tok', expires_in: 3600 } };
}

describe('Google Agenda', () => {
  it('le a conta de servico em base64 e assina um JWT verificavel', () => {
    const conta = g.lerContaDeServico()!;
    expect(conta.client_email).toBe('gerente@proj.iam.gserviceaccount.com');
    const jwt = g.montarJwt(conta, 1000);
    const [h, c, a] = jwt.split('.');
    const ok = createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(a, 'base64url'));
    expect(ok).toBe(true);
    const corpo = JSON.parse(Buffer.from(c, 'base64url').toString());
    expect(corpo).toMatchObject({ iss: conta.client_email, scope: 'https://www.googleapis.com/auth/calendar.events', exp: 4600 });
  });

  it('monta horarios: duracao padrao, dia inteiro com fim exclusivo, fim antes do inicio', () => {
    expect(g.montarHorario({ inicio: '2026-12-03T15:00' })).toEqual({
      start: { dateTime: '2026-12-03T15:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-12-03T16:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    expect(g.montarHorario({ inicio: '2026-12-31T23:30', duracaoMinutos: 60 })).toMatchObject({ end: { dateTime: '2027-01-01T00:30:00-03:00' } });
    expect(g.montarHorario({ inicio: '2026-12-03' })).toEqual({ start: { date: '2026-12-03' }, end: { date: '2026-12-04' } });
    expect(g.montarHorario({ inicio: '2026-12-03T15:00', fim: '2026-12-03T14:00' })).toHaveProperty('erro');
    expect(g.montarHorario({ inicio: 'amanha' })).toHaveProperty('erro');
  });

  it('cria evento marcado como do Gerente, com token Bearer', async () => {
    comToken();
    rotas[`POST ${AG}/events`] = (init) => ({ corpo: { id: 'ev1', ...JSON.parse(init.body), htmlLink: 'https://cal/ev1' } });
    const e = await g.criarEvento({ titulo: 'Reuniao fornecedor', inicio: '2026-12-03T15:00', lembreteMinutos: 30 });
    expect(e).toMatchObject({ id: 'ev1', titulo: 'Reuniao fornecedor', inicio: '2026-12-03 15:00', fim: '2026-12-03 16:00', criadoPeloGerente: true });
    const c = chamadas.find((x) => x.url === `${AG}/events`)!;
    expect(c.init.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(c.init.body).reminders.overrides[0].minutes).toBe(30);
  });

  it('nao altera nem cancela evento que o dono marcou na mao', async () => {
    comToken();
    rotas[`GET ${AG}/events/evDono`] = { corpo: { id: 'evDono', summary: 'Dentista', start: { dateTime: '2026-12-03T10:00:00-03:00' } } };
    await expect(g.cancelarEvento('evDono')).rejects.toThrow('nao foi criado pelo Gerente');
    await expect(g.alterarEvento('evDono', { titulo: 'x' })).rejects.toThrow('nao foi criado pelo Gerente');
    expect(chamadas.some((c) => c.init?.method === 'DELETE' || c.init?.method === 'PATCH')).toBe(false);
  });

  it('mover o inicio mantem a duracao do evento do Gerente', async () => {
    comToken();
    rotas[`GET ${AG}/events/evG`] = { corpo: { id: 'evG', summary: 'Call', start: { dateTime: '2026-12-03T10:00:00-03:00' }, end: { dateTime: '2026-12-03T10:30:00-03:00' }, extendedProperties: { private: { criadoPeloGerente: '1' } } } };
    rotas[`PATCH ${AG}/events/evG`] = (init) => ({ corpo: { id: 'evG', summary: 'Call', ...JSON.parse(init.body), extendedProperties: { private: { criadoPeloGerente: '1' } } } });
    const e = await g.alterarEvento('evG', { inicio: '2026-12-04T14:00' });
    expect(e).toMatchObject({ inicio: '2026-12-04 14:00', fim: '2026-12-04 14:30' });
  });

  it('lista eventos de um dia com o intervalo certo e explica 404 de agenda nao compartilhada', async () => {
    comToken();
    rotas[`GET ${AG}/events?`] = { corpo: { items: [{ id: 'a', summary: 'Almoco', start: { dateTime: '2026-12-03T12:00:00-03:00' }, end: { dateTime: '2026-12-03T13:00:00-03:00' } }, { id: 'b', status: 'cancelled' }] } };
    const l = await g.listarEventos('2026-12-03', '2026-12-03');
    expect(l).toHaveLength(1);
    const url = new URL(chamadas.find((c) => c.url.startsWith(`${AG}/events?`))!.url);
    expect(url.searchParams.get('timeMin')).toBe('2026-12-03T00:00:00-03:00');
    expect(url.searchParams.get('timeMax')).toBe('2026-12-04T00:00:00-03:00');
    rotas = {};
    comToken();
    rotas[`GET ${AG}/events?`] = { status: 404, corpo: { error: { message: 'Not Found' } } };
    await expect(g.listarEventos('2026-12-03', '2026-12-03')).rejects.toThrow('compartilhe');
  });

  it('texto da agenda do dia', () => {
    expect(textoDaAgenda([], '2026-12-03')).toBeNull();
    const t = textoDaAgenda([{ id: 'a', titulo: 'Almoco', inicio: '2026-12-03 12:00', fim: '2026-12-03 13:00', diaInteiro: false, criadoPeloGerente: false }], '2026-12-03')!;
    expect(t).toContain('03/12/2026');
    expect(t).toContain('12:00–13:00 Almoco');
  });
});

describe('Notion', () => {
  it('extrai o id de link ou id', () => {
    expect(n.idDoNotion('https://www.notion.so/joao/Gerente-MCS-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d?pvs=4')).toBe('1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d');
    expect(n.idDoNotion('1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d')).toBe('1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d');
    expect(n.idDoNotion('nada')).toBeNull();
  });

  it('texto vira blocos (lista com hifen) e corta trecho longo', () => {
    const b = n.blocosDeTexto('Titulo\n- item 1\n' + 'x'.repeat(2500));
    expect(b.map((x) => x.type)).toEqual(['paragraph', 'bulleted_list_item', 'paragraph']);
    expect(b[2].paragraph.rich_text[0].text.content).toHaveLength(2000);
  });
});

describe('memoria de longo prazo', () => {
  it('sem Notion: guarda no arquivo, nao duplica, entra nas instrucoes e esquece', async () => {
    expect(mem.ondeFicaAMemoria()).toBe('arquivo');
    const a = await mem.lembrarFato('A Bia cuida das ocorrencias da Shopee', 'pessoa');
    expect(a.jaSabia).toBe(false);
    const b = await mem.lembrarFato('a bia cuida das ocorrências da shopee ');
    expect(b.jaSabia).toBe(true);
    await mem.lembrarFato('Meta de dezembro: R$ 300 mil', 'meta');
    const bloco = await mem.memoriaParaInstrucoes();
    expect(bloco).toContain('O QUE VOCE JA SABE');
    expect(bloco).toContain('A Bia cuida das ocorrencias da Shopee (pessoa)');
    expect(sistema([], bloco)).toContain('Meta de dezembro');
    const amb = await mem.esquecerFato('a');
    expect(amb.opcoes?.length).toBe(2);
    const r = await mem.esquecerFato('Shopee');
    expect(r.esquecido?.fato).toContain('Bia');
    expect((await mem.listarFatos(true)).map((f) => f.fato)).toEqual(['Meta de dezembro: R$ 300 mil']);
  });

  it('com Notion: acha o banco da memoria na pagina e cria a linha la', async () => {
    const antes = { token: config.notionToken, pagina: config.notionPagina };
    (config as any).notionToken = 'secret_x';
    (config as any).notionPagina = 'https://notion.so/Gerente-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';
    try {
      const pai = '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d';
      rotas[`GET https://api.notion.com/v1/blocks/${pai}/children`] = { corpo: { results: [{ id: 'db1', type: 'child_database', child_database: { title: 'Memória do Gerente' } }] } };
      rotas['POST https://api.notion.com/v1/databases/db1/query'] = { corpo: { results: [] } };
      rotas['POST https://api.notion.com/v1/pages'] = (init) => {
        const b = JSON.parse(init.body);
        return { corpo: { id: 'p1', created_time: '2026-11-30T13:00:00Z', properties: { Fato: { type: 'title', title: [{ plain_text: b.properties.Fato.title[0].text.content }] }, Categoria: { select: { name: 'fornecedor' } } } } };
      };
      const r = await mem.lembrarFato('Fornecedor X atrasa 10 dias', 'fornecedor');
      expect(r).toMatchObject({ onde: 'notion', jaSabia: false, fato: { id: 'p1', fato: 'Fornecedor X atrasa 10 dias' } });
      const criar = chamadas.find((c) => c.url.endsWith('/v1/pages'))!;
      expect(JSON.parse(criar.init.body).parent).toEqual({ database_id: 'db1' });
      expect(criar.init.headers['notion-version']).toBe('2022-06-28');
      expect(ferramentasPessoaisAtivas().ativas.some((f) => f.definicao.name === 'notion_criar_nota')).toBe(true);
    } finally {
      (config as any).notionToken = antes.token;
      (config as any).notionPagina = antes.pagina;
    }
  });

  it('ferramentas ativas: agenda ligada (configurada aqui), Notion desligado', () => {
    const nomes = ferramentasPessoaisAtivas().ativas.map((f) => f.definicao.name);
    expect(nomes).toContain('agenda_criar_evento');
    expect(nomes).toContain('memoria_lembrar');
    expect(nomes).not.toContain('notion_buscar');
  });
});
