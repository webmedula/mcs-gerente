import { FastifyInstance } from 'fastify';
import { config } from '../config';
import { logger } from '../logger';
import { listarModelos, perguntar, resolverModelo } from '../assistant/conversa';
import { catalogo } from '../assistant/ferramentas';
import { provedorAtivo } from '../assistant/provedores';
import { esquecer, resumoDaMemoria } from '../assistant/memoria';
import { listarFatos, ondeFicaAMemoria } from '../assistant/memoriaLonga';
import { midiasPendentes, receberMidia, tratarBotao } from '../postagens';
import { instagramConfigurado } from '../integracoes/instagram';

/**
 * BOT DO TELEGRAM.
 *
 * Duas travas, porque cada mensagem respondida custa dinheiro e devolve dado financeiro da loja:
 *
 * 1. O caminho do webhook carrega um segredo. Sem ele o Telegram nem alcanca a rota — e o endereco
 *    nao aparece em lugar nenhum.
 * 2. So os chat ids da lista recebem resposta. Qualquer um pode achar um bot pelo nome e mandar
 *    mensagem; sem a lista, um estranho leria o faturamento e ainda gastaria a sua cota de API.
 *
 * Com a lista VAZIA o bot entra em modo de cadastro: responde so o proprio chat id, sem dado
 * nenhum, pra voce descobrir o seu e preencher a variavel. E o unico jeito de descobrir o id sem
 * expor dado por engano.
 */

const ultimosChatIds = new Set<string>();

function permitido(chatId: string): boolean {
  return config.telegramChatIds.length === 0 ? false : config.telegramChatIds.includes(chatId);
}

export async function enviar(chatId: string, texto: string): Promise<void> {
  if (!config.telegramBotToken) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Sem parse_mode: o texto do modelo pode conter _ ou * soltos, e o Telegram rejeita a
      // mensagem inteira quando o markdown nao fecha. Texto puro sempre entrega.
      body: JSON.stringify({ chat_id: chatId, text: texto.slice(0, 4000) }),
    });
    if (!res.ok) logger.warn('[TELEGRAM] Falha ao enviar:', await res.text());
  } catch (err: any) {
    logger.warn('[TELEGRAM] Erro de rede ao enviar:', err?.message || err);
  }
}

/** v1.13.0: chamada generica a API do bot (fotos, botoes, respostas de botao). Devolve o "result" ou lanca erro. */
export async function telegramApi(metodo: string, corpo: Record<string, unknown>): Promise<any> {
  if (!config.telegramBotToken) throw new Error('TELEGRAM_BOT_TOKEN nao configurado.');
  const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/${metodo}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(30000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(`Telegram ${metodo}: ${j?.description || `HTTP ${res.status}`}`);
  return j.result;
}

export async function telegramRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Webhook. Responde 200 sempre e processa em background: o Telegram reenvia a mesma mensagem se
   * demorar, e uma pergunta que leva 15s viraria tres perguntas cobradas.
   */
  app.post('/telegram/webhook/:segredo', async (req, reply) => {
    const { segredo } = req.params as { segredo: string };
    if (!config.telegramWebhookSecret || segredo !== config.telegramWebhookSecret) {
      reply.code(404);
      return { mensagem: 'nao encontrado' };
    }

    const update = req.body as any;
    reply.code(200).send({ ok: true });

    // v1.13.0: botoes da previa do Instagram. So o dono toca: chat fora da lista nao faz nada.
    if (update?.callback_query) {
      const cb = update.callback_query;
      const chatDoBotao = String(cb.message?.chat?.id ?? '');
      if (!permitido(chatDoBotao) || !String(cb.data ?? '').startsWith('ig:')) {
        await telegramApi('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => undefined);
        return;
      }
      await tratarBotao(cb).catch(async (err: any) => {
        logger.error('[TELEGRAM] Erro no botao:', err?.message || err);
        await enviar(chatDoBotao, `Nao consegui: ${err?.message || 'erro desconhecido'}`);
      });
      return;
    }

    const msg = update?.message ?? update?.edited_message;
    const chatId = String(msg?.chat?.id ?? '');
    // Foto/video com legenda: a legenda do Telegram e a mensagem. Midia so de mensagem nova (edicao nao baixa de novo).
    const texto = String(msg?.text ?? msg?.caption ?? '').trim();
    const temMidia = !!update?.message && !!(msg?.photo || msg?.video || msg?.document);
    if (!chatId || (!texto && !temMidia)) return;

    ultimosChatIds.add(chatId);

    if (!permitido(chatId)) {
      logger.warn(`[TELEGRAM] Mensagem de chat nao autorizado: ${chatId}`);
      if (config.telegramChatIds.length === 0) {
        await enviar(chatId, `Bot ainda nao liberado. Seu chat id e: ${chatId}\n\nColoque esse numero na variavel TELEGRAM_CHAT_IDS do servico e reinicie.`);
      } else if (config.qualidadeChatIds.includes(chatId)) {
        // v1.12.0: quem so recebe os avisos de qualidade (ex.: o Rodolfo) nao conversa com o bot
        await enviar(chatId, 'Por aqui eu so mando os avisos de produtos que voltaram com defeito de funcionamento. Os detalhes e a tratativa ficam na Central de Ocorrencias.');
      } else if (texto === '/start' || texto === '/meuid') {
        // v1.12.0: para cadastrar alguem nos avisos de qualidade, a pessoa manda /start e repassa o numero
        await enviar(chatId, `Seu chat id e: ${chatId}\n\nPasse esse numero para o responsavel pelo Gerente da MCS.`);
      }
      return;
    }

    if (texto === '/esquecer') {
      esquecer(chatId);
      await enviar(chatId, 'Pronto, esqueci a conversa. Pode comecar outro assunto.');
      return;
    }

    if (texto === '/memoria') {
      try {
        const fatos = await listarFatos(true);
        await enviar(chatId, fatos.length
          ? `O que eu lembro (${fatos.length}, guardado ${ondeFicaAMemoria() === 'notion' ? 'no Notion' : 'no meu arquivo'}):\n\n${fatos.slice(0, 40).map((f) => `- ${f.fato}`).join('\n')}\n\nPara apagar: "esquece que ...".`
          : 'Ainda nao guardei nada. Diga "lembra que ..." e eu guardo.');
      } catch (err: any) {
        await enviar(chatId, `Nao consegui ler a memoria: ${err?.message || err}`);
      }
      return;
    }

    if (texto === '/start' || texto === '/ajuda') {
      await enviar(chatId,
        `Gerente da MCS (${config.appVersion}). Consulto ml-analytics, ml-actions, tiny-pedidos-nf, a Central de Ocorrencias, o Backup do Tiny e o bot de perguntas, e cuido da sua agenda, do Notion, da minha memoria e dos posts no Instagram.\n\n` +
        'Exemplos:\n\n' +
        '- quanto vendemos ontem em todos os canais?\n' +
        '- quais anuncios dao mais lucro?\n' +
        '- o que preciso comprar essa semana?\n' +
        '- tem pedido pronto pra emitir nota?\n' +
        '- alguma nota deu erro hoje?\n' +
        '- quais anuncios estao na fila de recriacao?\n' +
        '- quantas reclamacoes estao abertas sem responsavel?\n' +
        '- o que esta na fila de cada pessoa da equipe?\n' +
        '- o backup do Tiny esta em dia?\n' +
        '- cade o pedido 12345 no Tiny?\n' +
        '- os sistemas estao todos funcionando?\n' +
        '- como esta a operacao hoje? o que preciso fazer?\n' +
        '- o que tenho na agenda amanha?\n' +
        '- marca reuniao com o fornecedor quinta as 15h\n' +
        '- salva no Notion um resumo das devolucoes do mes\n' +
        '- lembra que a Bia cuida das ocorrencias da Shopee\n' +
        '- (mande uma foto) posta no Instagram com a legenda "Chegou!" sexta as 18h\n\n' +
        'Eu lembro das ultimas mensagens desta conversa (/esquecer limpa) e guardo para sempre o que voce pedir para lembrar (/memoria mostra).\n' +
        'Nos sistemas da MCS eu so leio dados: nao emito nota, nao recrio anuncio e nao altero preco nem estoque. Escrevo so na sua agenda, no Notion, na minha memoria e no Instagram (e no Instagram so publico quando voce toca em Publicar na previa).');
      return;
    }

    if (temMidia) {
      if (instagramConfigurado()) {
        juntarMidia(chatId, msg, texto);
        return;
      }
      if (!texto) {
        await enviar(chatId, 'Recebi, mas o Instagram ainda nao esta ligado ao Gerente (falta INSTAGRAM_TOKEN). Por enquanto nao faco nada com fotos.');
        return;
      }
    }

    await responderComIa(chatId, texto);
  });

  /** Estado do assistente: provedor ativo, modelos que servem, e o que ainda falta configurar. */
  app.get('/debug/assistente', async () => {
    const provedor = provedorAtivo();
    const estado: any = {
      provedorAtivo: provedor.nome,
      provedorConfigurado: provedor.configurado(),
      chaves: {
        anthropic: config.anthropicApiKey ? 'configurada' : 'ausente',
        openrouter: config.openrouterApiKey ? 'configurada' : 'ausente',
      },
      modeloFixado: config.assistenteModelo || '(automatico)',
      telegramBotToken: config.telegramBotToken ? 'configurado' : 'FALTANDO',
      telegramWebhookSecret: config.telegramWebhookSecret ? 'configurado' : 'FALTANDO',
      chatIdsLiberados: config.telegramChatIds.length,
      chatIdsVistosRecentemente: [...ultimosChatIds],
      memoria: { trocasPorChat: config.memoriaTrocas, minutos: config.memoriaMinutos, conversasVivas: resumoDaMemoria() },
    };

    // Quais ferramentas o bot enxerga agora, por sistema (as do analytics vem de la).
    const cat = await catalogo(true);
    estado.ferramentasPorSistema = cat.porSistema;
    if (cat.avisos.length) estado.avisos = cat.avisos;

    if (provedor.configurado()) {
      try {
        const modelos = await listarModelos();
        estado.modelosQueAceitamFerramenta = modelos.length;
        // Lista longa demais nao ajuda a escolher; 40 ja cobre os conhecidos.
        estado.modelosDisponiveis = modelos.slice(0, 40);
        estado.modeloEmUso = await resolverModelo(true);
      } catch (err: any) {
        estado.erroNaApi = err?.message || String(err);
      }
    }

    estado.webhookParaRegistrar = config.telegramWebhookSecret
      ? `${config.baseUrl}/telegram/webhook/${config.telegramWebhookSecret}`
      : '(defina TELEGRAM_WEBHOOK_SECRET)';
    return estado;
  });

  /** Registra o webhook no Telegram, pra nao ser preciso montar a chamada na mao. */
  app.get('/debug/telegram/registrar', async (_req, reply) => {
    if (!config.telegramBotToken || !config.telegramWebhookSecret) {
      reply.code(409);
      return { mensagem: 'Faltam TELEGRAM_BOT_TOKEN e/ou TELEGRAM_WEBHOOK_SECRET.' };
    }
    const url = `${config.baseUrl}/telegram/webhook/${config.telegramWebhookSecret}`;
    const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/setWebhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, allowed_updates: ['message', 'callback_query'] }),
    });
    return { enviado: url, resposta: await res.json().catch(() => null) };
  });

  /** Pergunta pelo navegador, pra testar o assistente sem depender do Telegram. */
  app.get('/debug/perguntar', async (req, reply) => {
    const { q } = req.query as { q?: string };
    if (!q) return { mensagem: 'Use ?q=sua+pergunta&key=SUA_CHAVE' };
    try {
      return await perguntar(q);
    } catch (err: any) {
      reply.code(500);
      return { mensagem: err?.message || 'Erro no assistente' };
    }
  });
}

async function responderComIa(chatId: string, texto: string): Promise<void> {
  try {
    const r = await perguntar(texto, { conversa: chatId });
    logger.info(`[TELEGRAM] "${texto.slice(0, 60)}" -> ${r.passos} passo(s), ferramentas: ${r.ferramentasUsadas.join(', ') || 'nenhuma'}`);
    await enviar(chatId, r.texto);
  } catch (err: any) {
    logger.error('[TELEGRAM] Erro ao responder:', err?.message || err);
    await enviar(chatId, `Nao consegui responder: ${err?.message || 'erro desconhecido'}`);
  }
}

/**
 * v1.13.0: fotos e videos para o Instagram. Um album chega como varias mensagens com o mesmo media_group_id (a legenda
 * vem so numa delas): junta tudo por 2,5 s e trata de uma vez. Com legenda, a legenda vai para a IA; sem, o Gerente
 * so confirma que recebeu (sem gastar IA).
 */
const grupos = new Map<string, { itens: Array<ReturnType<typeof receberMidia>>; legenda: string; timer?: NodeJS.Timeout }>();
export const _esperaDoAlbumMs = { valor: 2500 };

function juntarMidia(chatId: string, msg: any, legenda: string): void {
  const chave = `${chatId}:${msg.media_group_id ?? `m${msg.message_id}`}`;
  const g = grupos.get(chave) ?? { itens: [], legenda: '' };
  grupos.set(chave, g);
  g.itens.push(receberMidia(chatId, msg));
  if (legenda) g.legenda = legenda;
  if (g.timer) clearTimeout(g.timer);
  g.timer = setTimeout(() => {
    grupos.delete(chave);
    void finalizarMidia(chatId, g.itens, g.legenda);
  }, msg.media_group_id ? _esperaDoAlbumMs.valor : 0);
}

async function finalizarMidia(chatId: string, itens: Array<ReturnType<typeof receberMidia>>, legenda: string): Promise<void> {
  const resultados = await Promise.allSettled(itens);
  const erros: string[] = [];
  let ok = 0;
  for (const r of resultados) {
    if (r.status === 'rejected') erros.push(r.reason?.message || String(r.reason));
    else if (r.value && 'erro' in r.value) erros.push(r.value.erro);
    else if (r.value) ok++;
  }
  const avisoDeErro = erros.length ? `\n\n${erros.length === 1 ? 'Uma nao entrou' : `${erros.length} nao entraram`}: ${[...new Set(erros)].join(' ')}` : '';
  if (!ok) {
    await enviar(chatId, `Nao consegui guardar: ${[...new Set(erros)].join(' ') || 'midia nao reconhecida.'}`);
    return;
  }
  if (legenda) {
    const nota = `[O dono mandou ${ok} foto(s)/video(s) junto com esta mensagem.]`;
    await responderComIa(chatId, `${nota}\n${legenda}`);
    if (avisoDeErro) await enviar(chatId, avisoDeErro.trim());
    return;
  }
  const total = (await midiasPendentes(chatId)).length;
  await enviar(chatId,
    `Recebi ${ok === 1 ? '1 foto/video' : `${ok} fotos/videos`}${total > ok ? ` (${total} guardados para o proximo post)` : ''}. ` +
    'Quer postar no Instagram? Me diga a legenda (ou peca para eu criar uma) e se e agora ou em que dia e hora.\n\n' +
    'Ex.: posta com a legenda "Chegou a lanterna nova!" sexta as 18h' + avisoDeErro);
}
