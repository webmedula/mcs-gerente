import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config';
import { logger } from '../logger';
import { perguntar, PerfilDoPainel } from '../assistant/conversa';
import { esquecer } from '../assistant/memoria';
import { normalizarTela } from '../assistant/manual';

/**
 * v1.11.0: CHAT "PERGUNTAR A IA" DOS PAINEIS.
 *
 * O botao do menu lateral (mcs-menu.js v2.1.0) abre GET /chat num painel ao lado (iframe). Aqui:
 * - Login com o MESMO e-mail e senha da Central de Ocorrencias. O Gerente pergunta a Central (rota
 *   /api/admin/ia/conferir-login, com a chave mcsia_ que ele ja usa) se a senha confere e qual e o perfil.
 *   Nenhuma senha fica guardada aqui; o navegador recebe um token assinado (CHAT_SEGREDO) que vale CHAT_HORAS.
 * - Perfil Gerente ve tudo que o Gerente le; Atendimento so atendimento e expedicao (sem valores).
 * - Teto de perguntas por pessoa por dia (CHAT_LIMITE_DIA), porque cada pergunta custa uma chamada de IA.
 * - So leitura, como no Telegram. Agenda, Notion e memoria de longo prazo ficam so no Telegram do dono.
 */

export interface UsuarioDoChat {
  email: string;
  nome: string;
  perfil: PerfilDoPainel;
  /** expira em (ms) */
  x: number;
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const assinar = (dados: string) => crypto.createHmac('sha256', config.chatSegredo).update(dados).digest('base64url');

export function criarToken(u: Omit<UsuarioDoChat, 'x'>, agora = Date.now()): string {
  const corpo = b64(JSON.stringify({ ...u, x: agora + config.chatHoras * 3600_000 }));
  return `${corpo}.${assinar(corpo)}`;
}

export function lerToken(token: string | undefined, agora = Date.now()): UsuarioDoChat | null {
  if (!token || !config.chatSegredo) return null;
  const [corpo, assinatura] = token.split('.');
  if (!corpo || !assinatura) return null;
  const esperada = Buffer.from(assinar(corpo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !crypto.timingSafeEqual(esperada, recebida)) return null;
  try {
    const u = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8')) as UsuarioDoChat;
    if (!u.email || typeof u.x !== 'number' || u.x < agora) return null;
    if (u.perfil !== 'gerente' && u.perfil !== 'atendimento') return null;
    return u;
  } catch {
    return null;
  }
}

// --- limites em memoria (o servico e um processo so) ------------------------------------------
const tentativasDeLogin = new Map<string, number[]>();
/** 8 tentativas por IP a cada 15 minutos (a Central tem o limite dela tambem). */
export function loginLiberado(ip: string, agora = Date.now()): boolean {
  const janela = 15 * 60_000;
  const lista = (tentativasDeLogin.get(ip) ?? []).filter((t) => agora - t < janela);
  if (lista.length >= 8) {
    tentativasDeLogin.set(ip, lista);
    return false;
  }
  lista.push(agora);
  tentativasDeLogin.set(ip, lista);
  return true;
}

const usoPorDia = new Map<string, { dia: string; n: number }>();
const hojeEmBrasilia = (agora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);

/** Conta uma pergunta; devolve false quando a pessoa passou do teto do dia. */
export function contarPergunta(email: string, agora = new Date()): { ok: boolean; usadas: number } {
  const dia = hojeEmBrasilia(agora);
  const u = usoPorDia.get(email);
  const n = u && u.dia === dia ? u.n : 0;
  if (config.chatLimiteDia > 0 && n >= config.chatLimiteDia) return { ok: false, usadas: n };
  usoPorDia.set(email, { dia, n: n + 1 });
  return { ok: true, usadas: n + 1 };
}

export function _limparLimites(): void {
  tentativasDeLogin.clear();
  usoPorDia.clear();
}

/** Pergunta a Central se o e-mail e a senha conferem. Fica fora do `chamar` de proposito: a trava de leitura das
 * ferramentas nao abre POST na Central, e esta chamada nao e uma ferramenta que o modelo alcance. */
export async function conferirNaCentral(email: string, senha: string, ip: string): Promise<{ nome: string; email: string; papel: string }> {
  if (!config.ocorrenciasBaseUrl || !config.ocorrenciasApiKey) {
    throw Object.assign(new Error('O login do chat usa a Central de Ocorrencias, que nao esta ligada ao Gerente (OCORRENCIAS_BASE_URL e OCORRENCIAS_API_KEY).'), { status: 503 });
  }
  let res: Response;
  try {
    res = await fetch(`${config.ocorrenciasBaseUrl}/api/admin/ia/conferir-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ocorrenciasApiKey}` },
      body: JSON.stringify({ email, senha, ip }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err: any) {
    throw Object.assign(new Error(`Nao consegui falar com a Central de Ocorrencias (${err?.message || err}).`), { status: 502 });
  }
  const corpo: any = await res.json().catch(() => null);
  if (res.status === 401) throw Object.assign(new Error('E-mail ou senha incorretos.'), { status: 401 });
  if (res.status === 429) throw Object.assign(new Error(corpo?.erro || 'Muitas tentativas. Aguarde alguns minutos.'), { status: 429 });
  if (res.status === 404) throw Object.assign(new Error('A Central de Ocorrencias ainda nao tem o login do chat (precisa da versao 1.32.0).'), { status: 502 });
  if (!res.ok) throw Object.assign(new Error(corpo?.erro || `A Central respondeu HTTP ${res.status}.`), { status: 502 });
  return corpo;
}

// --- pagina ------------------------------------------------------------------------------------
const PASTA_CHAT = process.env.CHAT_DIR || path.resolve(__dirname, '../../chat');
function arquivoDoChat(nome: string): string {
  return fs.readFileSync(path.join(PASTA_CHAT, nome), 'utf8');
}

function cabecalhosDaPagina(reply: FastifyReply): void {
  reply.header(
    'content-security-policy',
    `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' ${config.chatOrigens.join(' ')}`,
  );
  reply.header('x-content-type-options', 'nosniff');
  reply.header('referrer-policy', 'no-referrer');
  reply.header('cache-control', 'no-cache');
}

function usuarioDaRequisicao(req: FastifyRequest): UsuarioDoChat | null {
  const auth = req.headers.authorization;
  return lerToken(auth?.startsWith('Bearer ') ? auth.slice(7).trim() : undefined);
}

export async function chatRoutes(app: FastifyInstance): Promise<void> {
  app.get('/chat', async (_req, reply) => {
    cabecalhosDaPagina(reply);
    // As origens que podem conversar com o chat (postMessage da tela aberta) vao na pagina, num atributo.
    const html = arquivoDoChat('chat.html')
      .replace('{{VERSAO}}', config.appVersion)
      .replace('{{ORIGENS}}', config.chatOrigens.join(' ').replace(/[^a-z0-9:/.* -]/gi, ''));
    reply.type('text/html; charset=utf-8').send(html);
  });
  app.get('/chat/chat.js', async (_req, reply) => {
    cabecalhosDaPagina(reply);
    reply.type('application/javascript; charset=utf-8').send(arquivoDoChat('chat.js'));
  });
  app.get('/chat/chat.css', async (_req, reply) => {
    cabecalhosDaPagina(reply);
    reply.type('text/css; charset=utf-8').send(arquivoDoChat('chat.css'));
  });

  app.post('/chat/api/entrar', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!config.chatSegredo) {
      reply.code(503);
      return { erro: 'Chat desligado: defina CHAT_SEGREDO (ou SERVICE_API_KEY) no Gerente.' };
    }
    // Atras do proxy do EasyPanel o IP real e o ULTIMO do x-forwarded-for (o primeiro o navegador pode inventar).
    const ip = (String(req.headers['x-forwarded-for'] ?? '').split(',').pop() || req.ip || '').trim().slice(0, 64);
    if (!loginLiberado(ip)) {
      reply.code(429);
      return { erro: 'Muitas tentativas. Aguarde alguns minutos.' };
    }
    const corpo = (req.body ?? {}) as { email?: string; senha?: string };
    const email = String(corpo.email ?? '').trim().toLowerCase().slice(0, 160);
    const senha = String(corpo.senha ?? '').slice(0, 200);
    if (!email || !senha) {
      reply.code(400);
      return { erro: 'Informe e-mail e senha.' };
    }
    try {
      const u = await conferirNaCentral(email, senha, ip);
      const perfil: PerfilDoPainel = u.papel === 'gerente' ? 'gerente' : 'atendimento';
      const usuario = { email: u.email || email, nome: u.nome || email, perfil };
      logger.info(`[CHAT] Login de ${usuario.email} (${perfil})`);
      return { token: criarToken(usuario), usuario: { nome: usuario.nome, perfil } };
    } catch (err: any) {
      reply.code(err?.status || 500);
      return { erro: err?.message || 'Nao consegui entrar.' };
    }
  });

  app.get('/chat/api/eu', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const u = usuarioDaRequisicao(req);
    if (!u) {
      reply.code(401);
      return { erro: 'Entre de novo.' };
    }
    return { nome: u.nome, perfil: u.perfil };
  });

  app.post('/chat/api/perguntar', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const u = usuarioDaRequisicao(req);
    if (!u) {
      reply.code(401);
      return { erro: 'Seu acesso venceu. Entre de novo.' };
    }
    const corpo = (req.body ?? {}) as { pergunta?: string; tela?: string; nome?: string };
    const pergunta = String(corpo.pergunta ?? '').trim().slice(0, 2000);
    if (!pergunta) {
      reply.code(400);
      return { erro: 'Escreva a pergunta.' };
    }
    const cota = contarPergunta(u.email);
    if (!cota.ok) {
      reply.code(429);
      return { erro: `Limite de ${config.chatLimiteDia} perguntas por dia atingido. Volta amanha, ou pergunte ao gerente para aumentar (CHAT_LIMITE_DIA).` };
    }
    const tela = normalizarTela(corpo.tela);
    const nomeDaTela = String(corpo.nome ?? '').replace(/[\r\n]+/g, ' ').slice(0, 80);
    try {
      const r = await perguntar(pergunta, {
        conversa: `painel:${u.email}`,
        painel: { tela, nomeDaTela, perfil: u.perfil, nome: u.nome },
      });
      logger.info(`[CHAT] ${u.email} em ${tela || '-'}: "${pergunta.slice(0, 60)}" -> ${r.passos} passo(s), ferramentas: ${r.ferramentasUsadas.join(', ') || 'nenhuma'}`);
      return { texto: r.texto, ferramentas: r.ferramentasUsadas };
    } catch (err: any) {
      logger.error('[CHAT] Erro ao responder:', err?.message || err);
      reply.code(500);
      return { erro: `Nao consegui responder: ${err?.message || 'erro desconhecido'}` };
    }
  });

  app.post('/chat/api/esquecer', async (req, reply) => {
    const u = usuarioDaRequisicao(req);
    if (!u) {
      reply.code(401);
      return { erro: 'Entre de novo.' };
    }
    esquecer(`painel:${u.email}`);
    return { ok: true };
  });
}
