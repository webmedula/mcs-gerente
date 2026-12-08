import { promises as fs } from 'fs';
import { dirname } from 'path';
import { FastifyInstance } from 'fastify';
import { config } from './config';
import { logger } from './logger';
import { chamar } from './sistemas';
import { enviar } from './routes/telegram';

/**
 * AVISO DE QUALIDADE (v1.12.0).
 *
 * Quando a equipe confere uma devolucao como "Voltou com defeito de funcionamento" na Central de
 * Ocorrencias, o Gerente avisa no Telegram quem fala com o fabricante (QUALIDADE_CHAT_IDS, ex.: o
 * Rodolfo), com produto, lote, motivo, risco e o link do caso. Faz parte do controle de qualidade
 * exigido pelo Inmetro: a tratativa e os arquivos ficam registrados na propria Central.
 *
 * Le GET /api/admin/qualidade/casos (Central v1.34.0; sem dado do cliente) a cada QUALIDADE_MINUTOS.
 * Nao passa pela IA: texto pronto. Lembra os protocolos ja avisados em QUALIDADE_ARQUIVO; na primeira
 * rodada sem arquivo, avisa so o que foi conferido nas ultimas 6 horas (nao despeja os casos antigos).
 */

export interface CasoQualidade {
  protocolo: string;
  pedido?: string | null;
  produto?: string | null;
  sku?: string | null;
  conferenciaChave?: string | null;
  conferidaPor?: string | null;
  conferidaEm?: string | null;
  motivoReal?: string | null;
  lote?: string | null;
  risco?: string | null;
  solucao?: string | null;
  analise?: string | null;
}

/** "2026-12-08 12:00:00" (UTC, como a Central grava) -> Date. */
const dataUtc = (s: string) => new Date(s.replace(' ', 'T') + 'Z');

/** Casos a avisar agora. Pura, pra testar. */
export function casosNovos(casos: CasoQualidade[], avisados: Set<string> | null, agora: Date, horasPrimeiraVez = 6): CasoQualidade[] {
  return casos.filter((c) => {
    if (c.conferenciaChave !== 'defeito_funcionamento') return false;
    if (avisados) return !avisados.has(c.protocolo);
    return !!c.conferidaEm && agora.getTime() - dataUtc(c.conferidaEm).getTime() <= horasPrimeiraVez * 3600_000;
  });
}

export function textoDoAviso(c: CasoQualidade, linkBase: string): string {
  const linhas = [
    '🔧 Produto voltou com DEFEITO DE FUNCIONAMENTO',
    'Por favor, entre em contato com o fabricante.',
    '',
    `Produto: ${c.produto || '(sem nome)'}${c.sku ? ` (SKU ${c.sku})` : ''}`,
    c.lote ? `Modelo / lote: ${c.lote}` : 'Modelo / lote: nao informado',
    c.motivoReal ? `Motivo: ${c.motivoReal}` : null,
    c.risco ? `Risco a seguranca: ${c.risco}${c.risco === 'Sim' ? ' ⚠️' : ''}` : null,
    c.analise ? `Analise: ${c.analise.length > 400 ? c.analise.slice(0, 400) + '…' : c.analise}` : null,
    c.conferidaPor ? `Conferido por: ${c.conferidaPor}` : null,
    `Caso: ${c.protocolo}${c.pedido ? ` · pedido ${c.pedido}` : ''}`,
    `${linkBase}/painel#${encodeURIComponent(c.protocolo)}`,
    '',
    'Depois registre a tratativa com o fabricante e anexe as conversas no quadro "Analise de qualidade" do caso.',
  ];
  return linhas.filter((l) => l !== null).join('\n');
}

async function lerAvisados(): Promise<Set<string> | null> {
  try {
    const j = JSON.parse(await fs.readFile(config.qualidadeArquivo, 'utf8'));
    return new Set(Array.isArray(j) ? j.map(String) : []);
  } catch {
    return null;
  }
}

async function gravarAvisados(s: Set<string>): Promise<void> {
  await fs.mkdir(dirname(config.qualidadeArquivo), { recursive: true });
  // guarda os 2000 mais recentes (a ordem de insercao e mantida pelo Set)
  await fs.writeFile(config.qualidadeArquivo, JSON.stringify([...s].slice(-2000)));
}

let ultima: { em: string; casos: number; avisados: string[]; erro?: string } | null = null;

export async function rodarAvisoQualidade(): Promise<{ avisados: string[] }> {
  const r = await chamar('ocorrencias', '/api/admin/qualidade/casos?dias=14', { timeoutMs: 20000 });
  const casos: CasoQualidade[] = Array.isArray(r?.casos) ? r.casos : [];
  const antes = await lerAvisados();
  const novos = casosNovos(casos, antes, new Date());
  const avisados = new Set(antes ?? []);
  // na primeira rodada, os antigos entram como ja avisados
  if (!antes) for (const c of casos) avisados.add(c.protocolo);
  for (const c of novos) {
    const texto = textoDoAviso(c, config.ocorrenciasLinkBase);
    for (const chatId of config.qualidadeChatIds) await enviar(chatId, texto);
    avisados.add(c.protocolo);
  }
  await gravarAvisados(avisados);
  if (novos.length) logger.info(`[QUALIDADE] ${novos.length} caso(s) avisado(s): ${novos.map((c) => c.protocolo).join(', ')}`);
  ultima = { em: new Date().toISOString(), casos: casos.length, avisados: novos.map((c) => c.protocolo) };
  return { avisados: ultima.avisados };
}

export function startAvisoQualidade(): void {
  if (config.qualidadeMinutos <= 0) {
    logger.info('[QUALIDADE] Desligado (QUALIDADE_MINUTOS=0).');
    return;
  }
  if (!config.telegramBotToken || config.qualidadeChatIds.length === 0 || !config.ocorrenciasBaseUrl) {
    logger.info('[QUALIDADE] Sem destino (falta TELEGRAM_BOT_TOKEN, QUALIDADE_CHAT_IDS ou OCORRENCIAS_BASE_URL).');
    return;
  }
  const rodar = () => rodarAvisoQualidade().catch((err) => {
    ultima = { em: new Date().toISOString(), casos: 0, avisados: [], erro: err?.message || String(err) };
    logger.warn('[QUALIDADE] Falha:', err?.message || err);
  });
  setTimeout(rodar, 90 * 1000).unref();
  setInterval(rodar, config.qualidadeMinutos * 60 * 1000).unref();
  logger.info(`[QUALIDADE] Ligado: confere a cada ${config.qualidadeMinutos} min e avisa ${config.qualidadeChatIds.length} chat(s).`);
}

/** /debug/qualidade: estado; ?rodar=1 confere agora (e avisa o que for novo). */
export async function qualidadeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/debug/qualidade', async (req) => {
    const rodar = (req.query as { rodar?: string } | undefined)?.rodar === '1';
    const agora = rodar ? await rodarAvisoQualidade() : null;
    return {
      ligado: config.qualidadeMinutos > 0 && config.qualidadeChatIds.length > 0,
      aCadaMinutos: config.qualidadeMinutos,
      chats: config.qualidadeChatIds.length,
      ultimaRodada: ultima,
      avisadosAgora: agora?.avisados ?? null,
    };
  });
}
