import { FastifyInstance } from 'fastify';
import { config } from './config';
import { logger } from './logger';
import { enviar } from './routes/telegram';
import { horaEmBrasilia } from './avisoPromocoes';
import { agendaConfigurada, estadoDaAgenda, EventoResumido, listarEventos, testarAgenda } from './integracoes/google';
import { estadoDoNotion, notionConfigurado, testarNotion } from './integracoes/notion';
import { listarFatos, ondeFicaAMemoria } from './assistant/memoriaLonga';
import { buscarNaInternet, provedorDaInternet } from './integracoes/internet';

/**
 * AGENDA DO DIA (v1.9.0).
 *
 * Todo dia as AGENDA_RESUMO_HORA (padrao 8h de Brasilia; -1 desliga) manda no Telegram os compromissos do dia do
 * Google Agenda. Dia sem evento nao manda nada. Sem IA, sem custo de token.
 * Tambem as rotas de teste: /debug/agenda, /debug/notion e /debug/memoria.
 */

/** Texto da agenda do dia. Pura, exportada para teste. */
export function textoDaAgenda(eventos: EventoResumido[], dia: string): string | null {
  if (!eventos.length) return null;
  const [a, m, d] = dia.split('-');
  const linhas = eventos.map((e) => {
    const hora = e.diaInteiro ? 'dia todo' : `${e.inicio.slice(11, 16)}–${e.fim.slice(11, 16)}`;
    return `- ${hora} ${e.titulo}${e.local ? ` (${e.local})` : ''}`;
  });
  return `📅 Sua agenda de hoje (${d}/${m}/${a})\n\n${linhas.join('\n')}`;
}

async function montar(dia: string): Promise<string | null> {
  return textoDaAgenda(await listarEventos(dia, dia, undefined, 30), dia);
}

let ultimoDiaEnviado: string | null = null;

async function rodar(agora = new Date()): Promise<void> {
  const { hora, dia } = horaEmBrasilia(agora);
  if (hora !== config.agendaResumoHora || dia === ultimoDiaEnviado) return;
  ultimoDiaEnviado = dia;
  try {
    const texto = await montar(dia);
    if (!texto) return;
    for (const chatId of config.telegramChatIds) await enviar(chatId, texto);
    logger.info(`[AGENDA] Agenda do dia enviada para ${config.telegramChatIds.length} chat(s).`);
  } catch (err: any) {
    logger.warn('[AGENDA] Falha na agenda do dia:', err?.message || err);
  }
}

export function startAgendaDoDia(): void {
  if (!agendaConfigurada()) {
    logger.info('[AGENDA] Google Agenda nao configurado: agenda do dia desligada.');
    return;
  }
  if (config.agendaResumoHora < 0 || config.agendaResumoHora > 23) {
    logger.info('[AGENDA] Agenda do dia desligada (AGENDA_RESUMO_HORA=-1).');
    return;
  }
  if (!config.telegramBotToken || config.telegramChatIds.length === 0) return;
  setInterval(() => void rodar(), 5 * 60 * 1000).unref();
  logger.info(`[AGENDA] Agenda do dia ligada (${config.agendaResumoHora}h, horario de Brasilia).`);
}

export async function agendaDoDiaRoutes(app: FastifyInstance): Promise<void> {
  /** Estado do Google Agenda e os eventos de hoje; &enviar=1 manda a agenda de hoje agora. */
  app.get('/debug/agenda', async (req) => {
    const estado: any = estadoDaAgenda();
    if (!estado.configurada) return estado;
    try {
      estado.teste = await testarAgenda();
      const dia = horaEmBrasilia(new Date()).dia;
      estado.texto = await montar(dia);
      if ((req.query as { enviar?: string } | undefined)?.enviar === '1' && estado.texto) {
        for (const chatId of config.telegramChatIds) await enviar(chatId, estado.texto);
        estado.enviado = true;
      }
    } catch (err: any) {
      estado.erro = err?.message || String(err);
    }
    return estado;
  });

  app.get('/debug/notion', async () => {
    const estado: any = estadoDoNotion();
    if (!estado.configurado) return estado;
    try {
      estado.teste = await testarNotion();
    } catch (err: any) {
      estado.erro = err?.message || String(err);
    }
    return estado;
  });

  // v1.14.0: confere a chave da busca na internet (gasta 1 credito por chamada).
  app.get('/debug/internet', async (req) => {
    const termo = String((req.query as { termo?: string } | undefined)?.termo || 'Mercado Livre novidades para vendedores');
    const provedor = provedorDaInternet();
    if (!provedor) return { configurado: false, falta: 'TAVILY_API_KEY' };
    try {
      return { configurado: true, ...(await buscarNaInternet({ termo, quantos: 3 })) };
    } catch (err: any) {
      return { configurado: true, provedor, erro: err?.message || String(err) };
    }
  });

  app.get('/debug/memoria', async () => {
    try {
      const fatos = await listarFatos(true);
      return { onde: ondeFicaAMemoria(), arquivo: notionConfigurado() ? undefined : config.memoriaArquivo, total: fatos.length, fatos };
    } catch (err: any) {
      return { onde: ondeFicaAMemoria(), erro: err?.message || String(err) };
    }
  });
}
