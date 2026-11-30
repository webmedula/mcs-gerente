import { createSign } from 'node:crypto';
import { config } from '../config';

/**
 * GOOGLE AGENDA (v1.9.0).
 *
 * Acesso por CONTA DE SERVICO (service account), sem tela de login: o dono cria a conta de servico no Google
 * Cloud, baixa a chave JSON (GOOGLE_SERVICE_ACCOUNT_JSON) e COMPARTILHA a agenda dele com o e-mail da conta de
 * servico com a permissao "Fazer alteracoes nos eventos". GOOGLE_AGENDA_ID e o id da agenda (para a agenda
 * principal, o proprio e-mail do dono).
 *
 * Por que nao OAuth: com o app em "teste" no Google o token de login vence em 7 dias e o Gerente pararia
 * sozinho; a conta de servico nao vence. O token de acesso (1 h) e pedido assinando um JWT com a chave
 * privada (RS256, crypto do Node, sem biblioteca).
 *
 * Travas: o Gerente LE qualquer evento da agenda compartilhada, CRIA eventos novos, e so ALTERA ou CANCELA
 * eventos que ele mesmo criou (marcados em extendedProperties.private.criadoPeloGerente). Evento que o dono
 * marcou na mao nao e mexido por aqui.
 */

export const FUSO = 'America/Sao_Paulo';
/** Brasil sem horario de verao desde 2019: Brasilia e sempre -03:00. */
const OFFSET = '-03:00';
const ESCOPO = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3';

interface ContaDeServico {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/** Le o JSON da conta de servico: aceita o JSON puro ou em base64 (mais facil de colar no EasyPanel). */
export function lerContaDeServico(bruto = config.googleServiceAccountJson): ContaDeServico | null {
  const texto = bruto.trim();
  if (!texto) return null;
  const tentativas = [texto];
  if (!texto.startsWith('{')) {
    try {
      tentativas.push(Buffer.from(texto, 'base64').toString('utf8'));
    } catch {
      /* segue */
    }
  }
  for (const t of tentativas) {
    try {
      const j = JSON.parse(t);
      if (j?.client_email && j?.private_key) {
        // Colado em variavel de ambiente, o \n da chave as vezes vira o texto "\n".
        return { client_email: j.client_email, private_key: String(j.private_key).replace(/\\n/g, '\n'), token_uri: j.token_uri };
      }
    } catch {
      /* tenta a proxima */
    }
  }
  return null;
}

export function agendaConfigurada(): boolean {
  return !!config.googleAgendaId && !!lerContaDeServico();
}

export function estadoDaAgenda(): { configurada: boolean; falta: string[]; contaDeServico?: string; agenda?: string } {
  const conta = lerContaDeServico();
  const falta: string[] = [];
  if (!config.googleServiceAccountJson) falta.push('GOOGLE_SERVICE_ACCOUNT_JSON');
  else if (!conta) falta.push('GOOGLE_SERVICE_ACCOUNT_JSON invalido (precisa ter client_email e private_key)');
  if (!config.googleAgendaId) falta.push('GOOGLE_AGENDA_ID');
  return { configurada: falta.length === 0, falta, contaDeServico: conta?.client_email, agenda: config.googleAgendaId || undefined };
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** JWT assinado para trocar por token de acesso. Exportado para teste. */
export function montarJwt(conta: ContaDeServico, agoraSeg = Math.floor(Date.now() / 1000)): string {
  const cabecalho = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = b64url(JSON.stringify({
    iss: conta.client_email,
    scope: ESCOPO,
    aud: conta.token_uri || 'https://oauth2.googleapis.com/token',
    iat: agoraSeg,
    exp: agoraSeg + 3600,
  }));
  const assinatura = createSign('RSA-SHA256').update(`${cabecalho}.${corpo}`).sign(conta.private_key);
  return `${cabecalho}.${corpo}.${b64url(assinatura)}`;
}

let tokenEmCache: { token: string; vence: number } | null = null;

async function tokenDeAcesso(): Promise<string> {
  if (tokenEmCache && Date.now() < tokenEmCache.vence - 60_000) return tokenEmCache.token;
  const conta = lerContaDeServico();
  if (!conta) throw new Error('Google Agenda nao configurado (falta GOOGLE_SERVICE_ACCOUNT_JSON).');
  const res = await fetch(conta.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: montarJwt(conta) }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) {
    throw new Error(`Google recusou a conta de servico (${j?.error_description || j?.error || `HTTP ${res.status}`}). Confira a chave JSON e se a API do Google Calendar esta ativada no projeto.`);
  }
  tokenEmCache = { token: j.access_token, vence: Date.now() + Number(j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

async function google(metodo: string, caminho: string, corpo?: unknown): Promise<any> {
  if (!config.googleAgendaId) throw new Error('Google Agenda nao configurado (falta GOOGLE_AGENDA_ID).');
  const token = await tokenDeAcesso();
  const res = await fetch(`${API}/calendars/${encodeURIComponent(config.googleAgendaId)}${caminho}`, {
    method: metodo,
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(config.sistemaTimeoutMs),
  });
  if (res.status === 204) return null;
  const j: any = await res.json().catch(() => null);
  if (res.status === 404) {
    throw new Error(`Google Agenda: agenda ou evento nao encontrado. Se for a agenda, compartilhe "${config.googleAgendaId}" com ${lerContaDeServico()?.client_email} (permissao "Fazer alteracoes nos eventos").`);
  }
  if (res.status === 403) {
    throw new Error(`Google Agenda sem permissao (${j?.error?.message || '403'}). A agenda precisa estar compartilhada com ${lerContaDeServico()?.client_email} com "Fazer alteracoes nos eventos".`);
  }
  if (!res.ok) throw new Error(`Google Agenda respondeu HTTP ${res.status}: ${j?.error?.message || ''}`.trim());
  return j;
}

// ----------------------------------------------------------------------------- datas

/** "2026-12-01" (dia inteiro) ou "2026-12-01T14:30" (horario de Brasilia). Null se invalido. */
export function lerDataHora(v: unknown): { dia: string; hora?: string } | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return null;
  if (m[2] && (Number(m[2]) > 23 || Number(m[3]) > 59)) return null;
  return { dia: m[1], hora: m[2] ? `${m[2]}:${m[3]}` : undefined };
}

/** Soma minutos a "YYYY-MM-DDTHH:MM" em Brasilia e devolve no mesmo formato. */
export function somarMinutos(dia: string, hora: string, minutos: number): { dia: string; hora: string } {
  const d = new Date(new Date(`${dia}T${hora}:00${OFFSET}`).getTime() + minutos * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

function proximoDia(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Inicio/fim no formato do Google. Exportado para teste. */
export function montarHorario(entrada: { inicio: unknown; fim?: unknown; duracaoMinutos?: unknown; diaInteiro?: unknown }):
  { start: any; end: any } | { erro: string } {
  const ini = lerDataHora(entrada.inicio);
  if (!ini) return { erro: 'inicio invalido: use "YYYY-MM-DD" para o dia inteiro ou "YYYY-MM-DDTHH:MM" (horario de Brasilia).' };
  const fim = lerDataHora(entrada.fim);
  if (entrada.diaInteiro === true || !ini.hora) {
    // No Google o fim de um evento de dia inteiro e o dia SEGUINTE (exclusivo).
    const ultimo = fim?.dia && fim.dia >= ini.dia ? fim.dia : ini.dia;
    return { start: { date: ini.dia }, end: { date: proximoDia(ultimo) } };
  }
  let f: { dia: string; hora: string };
  if (fim?.hora) f = { dia: fim.dia, hora: fim.hora };
  else {
    const n = Number(entrada.duracaoMinutos);
    f = somarMinutos(ini.dia, ini.hora, Number.isFinite(n) && n > 0 ? Math.min(n, 24 * 60) : 60);
  }
  if (`${f.dia}T${f.hora}` <= `${ini.dia}T${ini.hora}`) return { erro: 'o fim precisa ser depois do inicio.' };
  return {
    start: { dateTime: `${ini.dia}T${ini.hora}:00${OFFSET}`, timeZone: FUSO },
    end: { dateTime: `${f.dia}T${f.hora}:00${OFFSET}`, timeZone: FUSO },
  };
}

// ----------------------------------------------------------------------------- eventos

export interface EventoResumido {
  id: string;
  titulo: string;
  inicio: string;
  fim: string;
  diaInteiro: boolean;
  local?: string;
  descricao?: string;
  criadoPeloGerente: boolean;
  link?: string;
}

/** "2026-12-01T14:30:00-03:00" -> "2026-12-01 14:30" em Brasilia. */
function legivel(x: any): string {
  if (x?.date) return x.date;
  if (!x?.dateTime) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(x.dateTime)).map((y) => [y.type, y.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function resumirEvento(e: any): EventoResumido {
  return {
    id: e.id,
    titulo: e.summary || '(sem titulo)',
    inicio: legivel(e.start),
    fim: legivel(e.end),
    diaInteiro: !!e.start?.date,
    local: e.location || undefined,
    descricao: e.description ? String(e.description).slice(0, 300) : undefined,
    criadoPeloGerente: e.extendedProperties?.private?.criadoPeloGerente === '1',
    link: e.htmlLink || undefined,
  };
}

/** Eventos entre dois dias (inclusive), em Brasilia. */
export async function listarEventos(de: string, ate: string, busca?: string, max = 50): Promise<EventoResumido[]> {
  const q = new URLSearchParams({
    timeMin: `${de}T00:00:00${OFFSET}`,
    timeMax: `${proximoDia(ate)}T00:00:00${OFFSET}`,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(Math.min(250, Math.max(1, max))),
    timeZone: FUSO,
  });
  if (busca) q.set('q', busca);
  const r = await google('GET', `/events?${q.toString()}`);
  return (r?.items ?? []).filter((e: any) => e.status !== 'cancelled').map(resumirEvento);
}

export interface NovoEvento {
  titulo: string;
  inicio: unknown;
  fim?: unknown;
  duracaoMinutos?: unknown;
  diaInteiro?: unknown;
  descricao?: string;
  local?: string;
  lembreteMinutos?: unknown;
}

export async function criarEvento(n: NovoEvento): Promise<EventoResumido> {
  const titulo = String(n.titulo ?? '').trim();
  if (!titulo) throw new Error('Falta o titulo do evento.');
  const h = montarHorario(n);
  if ('erro' in h) throw new Error(h.erro);
  const lembrete = Number(n.lembreteMinutos);
  const corpo: any = {
    summary: titulo.slice(0, 200),
    ...h,
    description: n.descricao ? String(n.descricao).slice(0, 4000) : undefined,
    location: n.local ? String(n.local).slice(0, 300) : undefined,
    extendedProperties: { private: { criadoPeloGerente: '1' } },
  };
  if (Number.isFinite(lembrete) && lembrete >= 0) {
    corpo.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: Math.min(40320, Math.trunc(lembrete)) }] };
  }
  return resumirEvento(await google('POST', '/events', corpo));
}

/** So eventos criados pelo Gerente podem ser alterados ou cancelados por ele. */
async function eventoDoGerente(id: string): Promise<any> {
  if (!/^[A-Za-z0-9_-]{1,1024}$/.test(id)) throw new Error('id de evento invalido.');
  const e = await google('GET', `/events/${encodeURIComponent(id)}`);
  if (e?.extendedProperties?.private?.criadoPeloGerente !== '1') {
    throw new Error('Esse evento nao foi criado pelo Gerente; por seguranca eu so altero ou cancelo os eventos que eu mesmo marquei. Mude pelo Google Agenda.');
  }
  return e;
}

export async function alterarEvento(id: string, m: Partial<NovoEvento>): Promise<EventoResumido> {
  const atual = await eventoDoGerente(id);
  const corpo: any = {};
  if (m.titulo) corpo.summary = String(m.titulo).slice(0, 200);
  if (m.descricao !== undefined) corpo.description = String(m.descricao).slice(0, 4000);
  if (m.local !== undefined) corpo.location = String(m.local).slice(0, 300);
  if (m.inicio !== undefined) {
    // Sem fim nem duracao novos, mantem a duracao que o evento ja tinha.
    let duracao = m.duracaoMinutos;
    if (m.fim === undefined && duracao === undefined && atual.start?.dateTime && atual.end?.dateTime) {
      duracao = (new Date(atual.end.dateTime).getTime() - new Date(atual.start.dateTime).getTime()) / 60000;
    }
    const h = montarHorario({ inicio: m.inicio, fim: m.fim, duracaoMinutos: duracao, diaInteiro: m.diaInteiro });
    if ('erro' in h) throw new Error(h.erro);
    Object.assign(corpo, h);
  }
  if (!Object.keys(corpo).length) throw new Error('Nada para alterar: diga o novo titulo, horario, local ou descricao.');
  return resumirEvento(await google('PATCH', `/events/${encodeURIComponent(id)}`, corpo));
}

export async function cancelarEvento(id: string): Promise<{ cancelado: string; titulo: string }> {
  const e = await eventoDoGerente(id);
  await google('DELETE', `/events/${encodeURIComponent(id)}`);
  return { cancelado: id, titulo: e.summary };
}

/** Teste do /debug/agenda: so le os proximos eventos. */
export async function testarAgenda(): Promise<unknown> {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
  const eventos = await listarEventos(hoje, hoje, undefined, 10);
  return { ok: true, eventosHoje: eventos.length };
}

/** So pra testes. */
export function _limparTokenGoogle(): void {
  tokenEmCache = null;
}
