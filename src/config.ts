import 'dotenv/config';

const semBarraFinal = (s: string) => s.replace(/\/+$/, '');
/** v1.7.1: numero de variavel de ambiente; texto que nao e numero (ex.: "2 reclamacoes") vira o padrao em vez de NaN. */
const numero = (v: string | undefined, padrao: number): number => {
  const n = Number(String(v ?? '').trim().replace(',', '.').match(/-?\d+(\.\d+)?/)?.[0]);
  return Number.isFinite(n) ? n : padrao;
};

export const config = {
  /** Versao — atualize a cada release. Exibida em /health e no /start do bot. */
  appVersion: 'gerente v1.16.0 (2026-12-29)',

  port: Number(process.env.PORT || 3020),
  /** Protege /debug/* deste servico (aceita x-api-key ou ?key=). */
  serviceApiKey: process.env.SERVICE_API_KEY || '',

  // --- os sistemas da MCS -------------------------------------------------------------
  // Cada um com a SUA chave (a SERVICE_API_KEY daquele servico). O Gerente nunca acessa banco
  // de ninguem: so fala com as APIs, como o painel de cada um ja faz.
  analyticsBaseUrl: semBarraFinal(process.env.ANALYTICS_BASE_URL || ''),
  analyticsApiKey: process.env.ANALYTICS_API_KEY || '',

  actionsBaseUrl: semBarraFinal(process.env.ACTIONS_BASE_URL || ''),
  actionsApiKey: process.env.ACTIONS_API_KEY || '',

  nfBaseUrl: semBarraFinal(process.env.NF_BASE_URL || ''),
  nfApiKey: process.env.NF_API_KEY || '',
  /** v1.5.1: o tiny-pedidos-nf protege /api/dashboard e /api/sales-report (faturamento) com uma SEGUNDA senha,
   * DASHBOARD_PASSWORD, no cabecalho x-dashboard-key. Sem ela aqui, vendas do dia e painel voltam 401 mesmo com a
   * chave certa. Copie o valor de DASHBOARD_PASSWORD do nf. */
  nfDashboardKey: process.env.NF_DASHBOARD_KEY || '',

  /** Central de Ocorrencias (mcs-ocorrencias). A chave NAO e a SERVICE_API_KEY: e uma chave mcsia_
   * criada no painel da Central (Equipe > Chaves do Gerente IA), enviada como Bearer. */
  ocorrenciasBaseUrl: semBarraFinal(process.env.OCORRENCIAS_BASE_URL || ''),
  ocorrenciasApiKey: process.env.OCORRENCIAS_API_KEY || '',

  /** Backup do Tiny (mcs-backup-tiny 0.9.2+, v1.5). A chave e a PANEL_API_KEY daquele servico, enviada como
   * x-api-key. So a rota de estado em JSON; o painel dele continua so por login. */
  backupBaseUrl: semBarraFinal(process.env.BACKUP_BASE_URL || ''),
  backupApiKey: process.env.BACKUP_API_KEY || '',

  /** v1.6: bot de perguntas do ML (mcs-bot). A chave e a BOT_API_KEY daquele servico, enviada como x-api-key.
   * So GET /api/estado (contagens, tempo de resposta e as perguntas pendentes com a sugestao do bot). */
  botBaseUrl: semBarraFinal(process.env.BOT_BASE_URL || ''),
  botApiKey: process.env.BOT_API_KEY || '',

  /** Relatorio mensal de saude do produto (v1.7): dia do mes e hora (Brasilia) do envio no Telegram. Hora -1 desliga. */
  relatorioSaudeDia: numero(process.env.RELATORIO_SAUDE_DIA, 1),
  relatorioSaudeHora: numero(process.env.RELATORIO_SAUDE_HORA, 9),
  /** Reclamacoes de defeito/quebra no mes a partir das quais o produto entra em "cobrar o fornecedor". */
  saudeMinReclamacoes: numero(process.env.SAUDE_MIN_RECLAMACOES, 2),
  /** Vezes que a mesma pergunta sobre o produto (medida, compatibilidade, kit...) se repete no mes para pedir correcao do anuncio. */
  saudeMinPerguntasRepetidas: numero(process.env.SAUDE_MIN_PERGUNTAS_REPETIDAS, 3),

  /** Tempo maximo de espera por um sistema. O Tiny as vezes demora; mais que isso o Telegram
   * fica sem resposta e o usuario pergunta de novo. */
  sistemaTimeoutMs: Number(process.env.SISTEMA_TIMEOUT_MS || 25000),
  /** Teto do resultado de UMA ferramenta enviado ao modelo (caracteres de JSON). Resultado maior
   * e cortado com aviso: lista enorme gasta a resposta inteira antes da conclusao. */
  resultadoMaxChars: Number(process.env.RESULTADO_MAX_CHARS || 12000),

  // --- assistente ----------------------------------------------------------------------------
  /** 'anthropic' | 'openrouter'. Vazio = usa a chave que estiver configurada. */
  assistenteProvedor: process.env.ASSISTENTE_PROVEDOR || '',
  /** Id do modelo. Vazio funciona na Anthropic (ela pergunta a API); no OpenRouter e obrigatorio. */
  assistenteModelo: process.env.ASSISTENTE_MODELO || process.env.ANTHROPIC_MODEL || '',

  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicBaseUrl: semBarraFinal(process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'),
  anthropicVersion: process.env.ANTHROPIC_VERSION || '2023-06-01',

  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openrouterBaseUrl: semBarraFinal(process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'),
  /** Teto de idas e voltas com ferramentas numa pergunta. Com tres sistemas, uma pergunta que
   * cruza dados usa mais passos que antes. v1.3: 10, porque o panorama chama varias de uma vez e o modelo
   * costuma aprofundar em 2 ou 3 delas depois. */
  assistenteMaxPassos: Number(process.env.ASSISTENTE_MAX_PASSOS || 10),
  /** v1.3: subiu de 1500 pra 2500. Um panorama com sugestoes nao cabia em 1500 e saia cortado. */
  assistenteMaxTokens: Number(process.env.ASSISTENTE_MAX_TOKENS || 2500),
  /** Memoria curta por conversa (v1.3): quantas trocas o Gerente lembra em cada chat e por quantos
   * minutos. MEMORIA_TROCAS=0 desliga. */
  memoriaTrocas: Number(process.env.MEMORIA_TROCAS || 10),
  memoriaMinutos: Number(process.env.MEMORIA_MINUTOS || 180),
  /** v1.9.0: memoria de longo prazo. Sem Notion, fica neste arquivo (monte a pasta como volume para nao perder no deploy). */
  memoriaArquivo: process.env.MEMORIA_ARQUIVO || 'data/memoria-longa.json',
  /** Quanto da memoria de longo prazo entra em cada pergunta (caracteres). 0 desliga a memoria de longo prazo. */
  memoriaLongaMaxChars: numero(process.env.MEMORIA_LONGA_MAX_CHARS, 4000),

  // --- chat dos paineis (v1.11.0) -------------------------------------------------------------
  /** Assina o login do chat "Perguntar a IA". Vazio = usa a SERVICE_API_KEY. Sem nenhuma das duas, o chat fica desligado. */
  chatSegredo: (process.env.CHAT_SEGREDO || process.env.SERVICE_API_KEY || '').trim(),
  /** Quantas horas o login do chat vale (depois pede e-mail e senha de novo). */
  chatHoras: numero(process.env.CHAT_HORAS, 24),
  /** Teto de perguntas por pessoa por dia (cada pergunta custa uma chamada de IA). 0 = sem teto. */
  chatLimiteDia: numero(process.env.CHAT_LIMITE_DIA, 80),
  /** Sites que podem abrir o chat dentro deles (frame-ancestors), separados por espaco ou virgula. */
  chatOrigens: (process.env.CHAT_ORIGENS || 'https://*.mcs.ind.br https://mcs.ind.br').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),

  // --- agenda e notas (v1.9.0) ---------------------------------------------------------------
  /** Chave JSON da conta de servico do Google (o JSON inteiro, ou em base64). */
  googleServiceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
  /** Id da agenda compartilhada com a conta de servico (para a agenda principal, o e-mail do dono). */
  googleAgendaId: (process.env.GOOGLE_AGENDA_ID || '').trim(),
  /** Hora (0-23, Brasilia) da agenda do dia no Telegram. -1 desliga. So manda se tiver evento. */
  agendaResumoHora: numero(process.env.AGENDA_RESUMO_HORA, 8),
  /** Segredo da integracao interna do Notion. */
  notionToken: (process.env.NOTION_TOKEN || '').trim(),
  /** Link ou id da pagina do Notion compartilhada com a integracao (notas e memoria ficam dentro dela). */
  notionPagina: (process.env.NOTION_PAGINA || '').trim(),
  /** Opcional: link ou id de um banco ja existente para a memoria. Vazio = acha ou cria "Memoria do Gerente". */
  notionMemoriaDb: (process.env.NOTION_MEMORIA_DB || '').trim(),
  notionVersion: process.env.NOTION_VERSION || '2022-06-28',

  // --- Instagram (v1.13.0) --------------------------------------------------------------------
  /** Token da API oficial da Meta. Comeca com "IG" (login do Instagram, vale 60 dias e o Gerente renova sozinho) ou "EAA"
   * (login do Facebook / usuario do sistema do Gerenciador de Negocios). Vazio = postagem no Instagram desligada. */
  instagramToken: (process.env.INSTAGRAM_TOKEN || '').trim(),
  /** Opcional: id da conta do Instagram. Vazio = o Gerente descobre pelo token. */
  instagramUserId: (process.env.INSTAGRAM_USER_ID || '').trim(),
  instagramApiVersion: (process.env.INSTAGRAM_API_VERSION || 'v25.0').trim(),
  /** Posts (rascunhos, agendados, publicados) e o token renovado. Use volume em /app/data. */
  instagramArquivo: process.env.INSTAGRAM_ARQUIVO || 'data/instagram.json',
  /** Fotos e videos recebidos no Telegram, servidos em BASE_URL/midia/... para a Meta buscar. */
  instagramMidiaPasta: process.env.INSTAGRAM_MIDIA_PASTA || 'data/instagram-midia',
  // --- Post do dia (v1.15.0) -------------------------------------------------------------------
  /** Hora (0-23, Brasilia) em que o post do dia vai ao ar. -1 desliga o post do dia. */
  postDiaHora: numero(process.env.POST_DIA_HORA, 18),
  /** Hora (0-23, Brasilia) em que a previa chega no Telegram. Ignorada no modo automatico. */
  postDiaHoraPrevia: numero(process.env.POST_DIA_HORA_PREVIA, 9),
  /** veto = sai sozinho, a previa da para cancelar ou trocar; aprovar = so sai com o botao; automatico = sem previa. */
  postDiaModo: (['veto', 'aprovar', 'automatico'].includes((process.env.POST_DIA_MODO || '').trim()) ? process.env.POST_DIA_MODO!.trim() : 'veto') as 'veto' | 'aprovar' | 'automatico',
  /** Dias da semana com post (0 = domingo ... 6 = sabado). Padrao: todos. */
  postDiaDias: (process.env.POST_DIA_DIAS || '0,1,2,3,4,5,6').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
  /** Mesmo produto so volta depois de N dias. */
  postDiaRepetirDias: numero(process.env.POST_DIA_REPETIR_DIAS, 30),
  /** Fotos do anuncio no carrossel (1 a 10). */
  postDiaFotos: numero(process.env.POST_DIA_FOTOS, 5),
  /** Fecho fixo da legenda. */
  postDiaChamada: process.env.POST_DIA_CHAMADA || 'Compre no site mcs.ind.br ou pelo WhatsApp (62) 9338-6776. Enviamos para todo o Brasil.',
  /** Hashtags fixas (somadas as da IA, ate 30 no total). */
  postDiaHashtags: process.env.POST_DIA_HASHTAGS || '#mcs #mcsimportados',
  /** v1.16.0: redes do post do dia, na ordem (instagram, facebook, tiktok, youtube). So as configuradas publicam. */
  postDiaRedes: (process.env.POST_DIA_REDES || 'instagram,facebook,tiktok,youtube').split(',').map((s) => s.trim().toLowerCase()).filter((s) => ['instagram', 'facebook', 'tiktok', 'youtube'].includes(s)),
  /** Segundos de cada foto no video gerado. */
  postDiaSegundosPorFoto: numero(process.env.POST_DIA_SEGUNDOS_POR_FOTO, 3),
  /** Fonte do texto no video (TTF). Vazio = procura a DejaVu Sans Bold. */
  postDiaFonte: process.env.POST_DIA_FONTE || '',
  ffmpeg: process.env.FFMPEG || 'ffmpeg',

  // --- Site mcs.ind.br (v1.16.0): de onde vem o produto do dia (API publica, so leitura) --------
  siteBaseUrl: semBarraFinal(process.env.SITE_BASE_URL || 'https://mcs.ind.br'),

  // --- Facebook (pagina) ------------------------------------------------------------------------
  /** Token de PAGINA (EAA..., de usuario do sistema do Gerenciador de Negocios nao vence) com pages_manage_posts. */
  facebookPageToken: (process.env.FACEBOOK_PAGE_TOKEN || '').trim(),
  facebookPageId: (process.env.FACEBOOK_PAGE_ID || '').trim(),

  // --- TikTok (Content Posting API) ------------------------------------------------------------
  tiktokClientKey: (process.env.TIKTOK_CLIENT_KEY || '').trim(),
  tiktokClientSecret: (process.env.TIKTOK_CLIENT_SECRET || '').trim(),
  /** Ate a TikTok auditar o app, so SELF_ONLY (privado) funciona. Depois: PUBLIC_TO_EVERYONE. */
  tiktokPrivacidade: (process.env.TIKTOK_PRIVACIDADE || 'SELF_ONLY').trim(),
  tiktokArquivo: process.env.TIKTOK_ARQUIVO || 'data/tiktok-token.json',

  // --- YouTube (Shorts) -------------------------------------------------------------------------
  youtubeClientId: (process.env.YOUTUBE_CLIENT_ID || '').trim(),
  youtubeClientSecret: (process.env.YOUTUBE_CLIENT_SECRET || '').trim(),
  /** public, unlisted ou private. Projeto do Google ainda nao auditado: o YouTube trava como privado mesmo pedindo public. */
  youtubePrivacidade: (process.env.YOUTUBE_PRIVACIDADE || 'public').trim(),
  youtubeArquivo: process.env.YOUTUBE_ARQUIVO || 'data/youtube-token.json',

  /** Vigia de logins (v1.4): a cada N minutos confere os logins do ML e do Tiny nos servicos e
   * avisa no Telegram so quando algo muda. 0 desliga. */
  vigiaMinutos: Number(process.env.VIGIA_MINUTOS || 30),

  /** v1.12.0: aviso de qualidade. Chats (separados por virgula) que recebem os casos de "defeito de
   * funcionamento" da Central para falar com o fabricante (ex.: o Rodolfo). So recebem aviso: nao
   * conversam com o bot (para isso precisam estar tambem em TELEGRAM_CHAT_IDS). */
  qualidadeChatIds: (process.env.QUALIDADE_CHAT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  qualidadeMinutos: Number(process.env.QUALIDADE_MINUTOS ?? 15),
  qualidadeArquivo: process.env.QUALIDADE_ARQUIVO || 'data/qualidade-avisados.json',
  /** Endereco publico do painel da Central, para o link do caso no aviso. */
  ocorrenciasLinkBase: semBarraFinal(process.env.OCORRENCIAS_LINK_BASE || 'https://atendimento.mcs.ind.br'),

  // --- Telegram ------------------------------------------------------------------------------
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  /** Segredo no CAMINHO do webhook: sem ele o Telegram nem alcanca a rota. */
  telegramWebhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
  /** Quem pode conversar com o bot. VAZIO = ninguem (o bot so informa o proprio chat id). */
  telegramChatIds: (process.env.TELEGRAM_CHAT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Hora (0-23, Brasilia) do aviso diario de promocoes novas do ML. -1 desliga. */
  avisoPromocoesHora: Number(process.env.AVISO_PROMOCOES_HORA ?? 9),
  /** v1.8.0: radar semanal de mercado do ML. Dia (0 = domingo, 1 = segunda) e hora (0-23, Brasilia); hora -1 desliga. */
  radarMercadoDia: Number(process.env.RADAR_MERCADO_DIA ?? 1),
  radarMercadoHora: Number(process.env.RADAR_MERCADO_HORA ?? 9),
  /** Endereco publico deste servico — usado pra registrar o webhook no Telegram. */
  baseUrl: semBarraFinal(process.env.BASE_URL || ''),
};
