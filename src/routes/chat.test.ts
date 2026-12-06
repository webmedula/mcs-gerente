import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { _limparLimites, contarPergunta, criarToken, lerToken, loginLiberado } from './chat';
import { buildServer } from '../server';

describe('chat dos paineis: token e limites', () => {
  afterEach(() => { _limparLimites(); vi.restoreAllMocks(); });

  it('token assinado volta igual e recusa adulterado ou vencido', () => {
    (config as any).chatSegredo = 'segredo-teste';
    const t = criarToken({ email: 'bia@mcs', nome: 'Bia', perfil: 'atendimento' }, 1000);
    expect(lerToken(t, 2000)?.perfil).toBe('atendimento');
    const [corpo, ass] = t.split('.');
    const trocado = Buffer.from(JSON.stringify({ email: 'bia@mcs', nome: 'Bia', perfil: 'gerente', x: 9e15 })).toString('base64url');
    expect(lerToken(`${trocado}.${ass}`, 2000)).toBeNull();
    expect(lerToken(`${corpo}.${ass}`, 1000 + config.chatHoras * 3600_000 + 1)).toBeNull();
    expect(lerToken('lixo', 2000)).toBeNull();
  });

  it('limita tentativas de login por IP', () => {
    for (let i = 0; i < 8; i++) expect(loginLiberado('1.1.1.1', 0)).toBe(true);
    expect(loginLiberado('1.1.1.1', 1)).toBe(false);
    expect(loginLiberado('2.2.2.2', 1)).toBe(true);
    expect(loginLiberado('1.1.1.1', 16 * 60_000)).toBe(true);
  });

  it('teto de perguntas por dia', () => {
    (config as any).chatLimiteDia = 2;
    const d = new Date('2026-12-06T15:00:00Z');
    expect(contarPergunta('a', d).ok).toBe(true);
    expect(contarPergunta('a', d).ok).toBe(true);
    expect(contarPergunta('a', d).ok).toBe(false);
    expect(contarPergunta('a', new Date('2026-12-07T15:00:00Z')).ok).toBe(true);
    (config as any).chatLimiteDia = 80;
  });
});

describe('chat dos paineis: rotas', () => {
  it('pagina abre com frame-ancestors dos paineis; perguntar sem login = 401', async () => {
    (config as any).chatSegredo = 'segredo-teste';
    const app = buildServer();
    const pag = await app.inject({ method: 'GET', url: '/chat?embed=1&tela=analytics%23operacao' });
    expect(pag.statusCode).toBe(200);
    expect(pag.headers['content-security-policy']).toContain('frame-ancestors');
    expect(pag.body).toContain('Assistente MCS');
    expect((await app.inject({ method: 'GET', url: '/chat/chat.js' })).statusCode).toBe(200);
    const r = await app.inject({ method: 'POST', url: '/chat/api/perguntar', payload: { pergunta: 'oi' } });
    expect(r.statusCode).toBe(401);
  });

  it('login confere na Central e devolve token com o perfil', async () => {
    (config as any).chatSegredo = 'segredo-teste';
    (config as any).ocorrenciasBaseUrl = 'https://central.teste';
    (config as any).ocorrenciasApiKey = 'mcsia_x';
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ nome: 'Bia', email: 'bia@mcs', papel: 'atendimento' }), { status: 200 }));
    const app = buildServer();
    const r = await app.inject({ method: 'POST', url: '/chat/api/entrar', payload: { email: 'Bia@MCS', senha: 'x' } });
    expect(r.statusCode).toBe(200);
    expect(f.mock.calls[0][0]).toBe('https://central.teste/api/admin/ia/conferir-login');
    const { token, usuario } = r.json();
    expect(usuario.perfil).toBe('atendimento');
    const eu = await app.inject({ method: 'GET', url: '/chat/api/eu', headers: { authorization: `Bearer ${token}` } });
    expect(eu.json().nome).toBe('Bia');

    f.mockResolvedValue(new Response(JSON.stringify({ erro: 'x' }), { status: 401 }));
    const errado = await app.inject({ method: 'POST', url: '/chat/api/entrar', payload: { email: 'bia@mcs', senha: 'y' } });
    expect(errado.statusCode).toBe(401);
    expect(errado.json().erro).toContain('incorretos');
  });
});
