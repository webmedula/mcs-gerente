# mcs-gerente — v1.16.0 (2026-12-29)

> **v1.16.0:** **post do dia com os produtos do site, em vídeo, em 4 redes.** O produto vem do site mcs.ind.br
> (`SITE_BASE_URL`, API pública): primeiro os que nunca saíram, lançamentos e destaques na frente, sem repetir em
> `POST_DIA_REPETIR_DIAS`. O vídeo vertical (1080x1920) é o aprovado na aba Vídeos do ml-analytics quando existe; senão o
> Gerente monta um com ffmpeg a partir das fotos do anúncio do ML (maiores; sem anúncio, as do site): logo, nome, preço e
> Pix na faixa laranja, site, e quadro final com WhatsApp. A IA escreve o texto e cada rede recebe a sua legenda com preço,
> Pix e link do produto. Rede que falha não derruba as outras; o aviso no Telegram traz o link de cada uma.
> - `POST_DIA_REDES` (padrão `instagram,facebook,tiktok,youtube`; só as configuradas entram), `POST_DIA_SEGUNDOS_POR_FOTO` (3),
>   `POST_DIA_FONTE` (vazio = DejaVu Sans Bold da imagem), `FFMPEG`.
> - **Facebook (página):** no mesmo app da Meta, `pages_manage_posts` + `pages_read_engagement`; `FACEBOOK_PAGE_TOKEN`
>   (token de página, de preferência de usuário do sistema) e `FACEBOOK_PAGE_ID`.
> - **TikTok:** app em developers.tiktok.com com Login Kit + Content Posting API (Direct Post), escopos `user.info.basic` e
>   `video.publish`, redirect `BASE_URL/oauth/tiktok/volta`. `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`; entrar uma vez em
>   `BASE_URL/oauth/tiktok/entrar?key=SERVICE_API_KEY`. Até a TikTok auditar o app o post sai privado
>   (`TIKTOK_PRIVACIDADE=SELF_ONLY`); depois, `PUBLIC_TO_EVERYONE`.
> - **YouTube Shorts:** projeto no Google Cloud com a YouTube Data API v3, tela de consentimento (usuário de teste = conta do
>   canal), ID do cliente OAuth "Aplicativo da Web" com redirect `BASE_URL/oauth/youtube/volta`. `YOUTUBE_CLIENT_ID`,
>   `YOUTUBE_CLIENT_SECRET`; entrar uma vez em `BASE_URL/oauth/youtube/entrar?key=SERVICE_API_KEY`. Projeto não auditado:
>   o YouTube deixa o vídeo privado até a auditoria. `YOUTUBE_PRIVACIDADE` (padrão `public`).
> - Tokens do TikTok e do YouTube ficam em `data/` (volume `/app/data`) e renovam sozinhos. A imagem agora traz `ffmpeg` e
>   `font-dejavu`. Teste: `GET /debug/post-do-dia?key=...` (redes, fila, histórico; `&preparar=1&codigo=MCSFI20`).
>
> **v1.15.0:** **post do dia no Instagram.** Todo dia o Gerente escolhe sozinho um produto entre os mais vendidos dos
> últimos 30 dias (lista da aba Vídeos do ml-analytics), pulando os pausados no ML e os que já saíram nos últimos 30 dias.
> Usa o vídeo da aba Vídeos quando ele foi aprovado (vira reels); senão, até 5 fotos do anúncio em carrossel. A IA escreve a
> legenda (sem preço) e no fim entram a chamada e as hashtags fixas. Modos (`POST_DIA_MODO`): **veto** (padrão: prévia às 9h
> já agendada para as 18h, com botões Trocar produto e Cancelar), **aprovar** (só sai com o botão Agendar) e **automatico**
> (sem prévia). Ferramentas: `post_do_dia_fila`, `post_do_dia_preparar`, `post_do_dia_legenda`, `post_do_dia_cancelar`.
> Variáveis (todas opcionais): `POST_DIA_HORA` (18; -1 desliga), `POST_DIA_HORA_PREVIA` (9), `POST_DIA_MODO` (veto),
> `POST_DIA_DIAS` (0,1,2,3,4,5,6; 0 = domingo), `POST_DIA_REPETIR_DIAS` (30), `POST_DIA_FOTOS` (5), `POST_DIA_CHAMADA`,
> `POST_DIA_HASHTAGS`. Precisa do Instagram ligado (abaixo) e do ml-analytics. Teste: `GET /debug/post-do-dia?key=...`
> (fila e histórico; `&preparar=1` prepara agora, `&item=MLB...` força um anúncio).
>
> **v1.13.0:** **posts no Instagram pelo Telegram.** O dono manda foto(s) ou vídeo ao bot (álbum vira carrossel, vídeo
> sozinho vira reels) e pede "posta com a legenda X" (agora, ou "sexta às 18h"). A IA chama `instagram_preparar_post`,
> que manda a **prévia** (fotos, legenda exata, horário) com os botões **Publicar/Agendar** e **Cancelar**. **Só o botão
> publica**: a IA não tem ferramenta de publicar. Agendados saem na hora (relógio de 1 min) e o Gerente avisa com o link.
> Outras ferramentas: `instagram_posts` (agendados e últimos), `instagram_cancelar_agendado`, `instagram_conta`.
> API oficial da Meta (Instagram Platform, content publishing; limite da Meta: 100 posts por API em 24 h). Variáveis:
> - `INSTAGRAM_TOKEN`: token do app da Meta. **"IG..."** = login do Instagram (conta comercial ou de criador, sem página do
>   Facebook; vale 60 dias e o Gerente renova sozinho todo ~10 dias, guardando em `data/instagram-token.json`).
>   **"EAA..."** = login do Facebook (conta ligada a página; token de usuário do sistema não vence).
> - `BASE_URL` (já usada no webhook): a Meta baixa as fotos de `BASE_URL/midia/<nome aleatório>`, rota aberta.
> - Opcionais: `INSTAGRAM_USER_ID` (vazio = descobre pelo token), `INSTAGRAM_API_VERSION` (padrão `v25.0`),
>   `INSTAGRAM_ARQUIVO` (padrão `data/instagram.json`), `INSTAGRAM_MIDIA_PASTA` (padrão `data/instagram-midia`). Use volume em `/app/data`.
> - **Depois do deploy, abra `/debug/telegram/registrar?key=...` uma vez**: o webhook passa a receber os toques nos botões
>   (`callback_query`). Teste: `GET /debug/instagram?key=...` (conta, limite de 24 h, validade do token, agendados).
> Feed só aceita foto JPEG entre 4:5 e 1,91:1 (o Gerente avisa antes); story aceita vertical. Arquivo de imagem que não é
> JPEG é recusado (mande como foto). Mídias somem 3 dias depois de usadas.


> **v1.12.0:** **aviso de qualidade.** Quando a Central (1.34.0) confere uma devolução como "Voltou com defeito de
> funcionamento", o Gerente manda no Telegram, para os chats de `QUALIDADE_CHAT_IDS` (ex.: quem fala com o fabricante),
> produto, SKU, lote, motivo, risco, análise e o link do caso. Confere a cada `QUALIDADE_MINUTOS` (padrão 15; 0 desliga) a
> rota `GET /api/admin/qualidade/casos` (sem dado do cliente) e lembra quem já foi avisado em `QUALIDADE_ARQUIVO`
> (padrão `data/qualidade-avisados.json`; use volume). Link do caso: `OCORRENCIAS_LINK_BASE` (padrão
> `https://atendimento.mcs.ind.br`). Para cadastrar a pessoa: ela manda `/start` ao bot, recebe o chat id e esse número
> vai em `QUALIDADE_CHAT_IDS`. Quem está só nessa lista recebe os avisos mas não conversa com o bot. `/debug/qualidade`
> mostra o estado (`?rodar=1` confere na hora).

> **v1.11.0:** **chat "Perguntar à IA" dentro dos painéis.** O botão do menu lateral (`mcs-menu.js` v2.1.0) abre, do lado
> direito de qualquer painel, a página `GET /chat` deste serviço. O chat sabe em que tela a pessoa está e:
> - **explica telas e processos** a partir do **manual dos sistemas** em `manual/*.md` (uma seção `## [id] Título` por tela;
>   o id é `sistema` ou `sistema#aba`). Só o índice e a seção da tela aberta vão em cada pergunta; o resto o modelo lê com
>   a ferramenta `manual_ler`. Para mudar o que a IA explica, edite esses arquivos;
> - **responde com dados** e **dá dicas** usando as mesmas ferramentas do Telegram, só leitura.
>
> **Login = e-mail e senha da Central de Ocorrências** (precisa da Central 1.32.0, rota `/api/admin/ia/conferir-login`, com a
> mesma `OCORRENCIAS_API_KEY`). Perfil **Gerente** vê tudo que o Gerente lê; **Atendimento** só atendimento e expedição, sem
> faturamento, margem nem custo. Agenda, Notion e memória de longo prazo continuam só no Telegram do dono.
> Variáveis: `CHAT_SEGREDO` (assina o login; vazio usa a `SERVICE_API_KEY`), `CHAT_HORAS` (validade do login, padrão 24),
> `CHAT_LIMITE_DIA` (perguntas por pessoa por dia, padrão 80; 0 = sem teto), `CHAT_ORIGENS` (quem pode abrir o chat dentro de
> si, padrão `https://*.mcs.ind.br https://mcs.ind.br`). Rotas: `GET /chat`, `POST /chat/api/entrar`, `GET /chat/api/eu`,
> `POST /chat/api/perguntar`, `POST /chat/api/esquecer`.

> **v1.10.0:** **radar de produtos.** Na segunda às 9h, depois do radar de mercado, vai uma segunda mensagem com as melhores
> ideias de produto novo (Shopee + Mercado Livre + AliExpress), vindas da ferramenta `radar_produtos` do ml-analytics (v67).
> Sem foto ou sem ideia, não manda nada. Também responde "o que está viralizando em pet?". Teste:
> `GET /debug/radar-produtos?key=...` (`&enviar=1` manda agora). Usa o mesmo dia e hora do radar de mercado.

> **v1.9.0:** **agenda, Notion e memória de longo prazo.** Nos sistemas da MCS o Gerente continua só lendo; agora ele
> também escreve em três coisas do dono:
> - **Google Agenda** (`agenda_eventos`, `agenda_criar_evento`, `agenda_alterar_evento`, `agenda_cancelar_evento`): "o que tenho
>   amanhã?", "marca reunião com o fornecedor quinta às 15h". Acesso por **conta de serviço** (não vence como o login OAuth
>   em modo teste): `GOOGLE_SERVICE_ACCOUNT_JSON` (o JSON da chave, puro ou em base64) + `GOOGLE_AGENDA_ID` (o e-mail da agenda),
>   e a agenda compartilhada com o e-mail da conta de serviço em "Fazer alterações nos eventos". Trava: ele só altera ou cancela
>   eventos que ele mesmo criou. Todo dia às `AGENDA_RESUMO_HORA` (padrão 8h; `-1` desliga) manda a agenda do dia, se tiver evento.
> - **Notion** (`notion_buscar`, `notion_ler_pagina`, `notion_criar_nota`, `notion_acrescentar`): integração interna
>   (`NOTION_TOKEN`) + uma página compartilhada com ela (`NOTION_PAGINA`, o link). Notas viram subpáginas dela. Não apaga página.
> - **Memória de longo prazo** (`memoria_lembrar`, `memoria_listar`, `memoria_esquecer`): "lembra que a Bia cuida da Shopee".
>   Os fatos entram em toda pergunta, em qualquer conversa, e sobrevivem a deploy. Com Notion, ficam no banco
>   "Memória do Gerente" dentro da página (criado sozinho; dá pra editar por lá); sem Notion, em `MEMORIA_ARQUIVO`
>   (padrão `data/memoria-longa.json`, precisa de volume em `/app/data`). `/memoria` no Telegram mostra o que ele lembra.
> Testes: `GET /debug/agenda?key=...` (`&enviar=1` manda a agenda de hoje), `/debug/notion`, `/debug/memoria`.


> **v1.8.0:** **mercado do ML.** O Gerente passa a usar as ferramentas `mercado_*` do ml-analytics (v57+): mais vendidos por
> categoria, buscas em alta, vendedores e preços de um produto de catálogo, busca de produto e radar. Toda semana
> (`RADAR_MERCADO_DIA`, padrão 1 = segunda, às `RADAR_MERCADO_HORA`, padrão 9h de Brasília; `-1` desliga) manda no Telegram
> o **radar de mercado**: nossos produtos na lista de mais vendidos (subiu, caiu, saiu), quem entrou, quem subiu forte e as
> buscas em alta, comparando com a semana anterior. Sem IA. Teste: `GET /debug/radar-mercado?key=...` (`&enviar=1` manda agora).

> **v1.7.3:** anúncio sem opinião (nota 0) não esconde mais a nota ruim de outro anúncio do mesmo produto na lista "Nota baixa".
>
> **v1.7.2:** relatório de saúde mais limpo. "Cobrar o fornecedor" mostra só os motivos de defeito (sem "Comprador se
> arrependeu") e o prejuízo dessas devoluções, em ordem de quem tem mais defeito. "Corrigir o anúncio" pede o mesmo mínimo
> de reclamações (`SAUDE_MIN_RECLAMACOES`) de "diferente do anunciado" e vem em ordem. O SKU de cada anúncio passa a vir
> de `GET /api/skus` do ml-analytics (v53+), que não depende das vendas nem do Tiny; a margem fica só para o % vendido.

> **v1.7.1:** ajustes do primeiro relatório real (outubro). (1) Os **códigos de motivo do ML** (`repentant_buyer`,
> `broken_item`, `different_than_published`...) agora decidem a lista e aparecem em português; antes, devolução por
> arrependimento contava como defeito. (2) Sem SKU, anúncios com o **mesmo título** viram um produto só. (3) Variável de
> limite com texto junto (ex.: `2 reclamações`) usa o número em vez de desligar a regra; o `/debug` mostra os `criterios` usados.
> (4) Quando a margem do ml-analytics (SKU e vendas por anúncio) não responde, isso aparece em "Faltou".
>
> **v1.7.0:** **saúde do produto.** Todo mês (dia `RELATORIO_SAUDE_DIA`, padrão 1, às `RELATORIO_SAUDE_HORA`, padrão 9h de
> Brasília; `-1` desliga) o Gerente junta por produto (SKU, ou o anúncio MLB) as reclamações da Central de Ocorrências
> (v1.14.0+, `GET /api/admin/saude-produtos`), as perguntas que se repetem no anúncio (mcs-bot 0.12.0+, `GET /api/saude-produtos`)
> e a nota do anúncio (ml-analytics `/api/ratings`; SKU e unidades por anúncio de `/api/margem`) e manda no Telegram três
> listas: **cobrar o fornecedor** (defeito, quebra, peça faltando; a partir de `SAUDE_MIN_RECLAMACOES`, padrão 2),
> **corrigir o anúncio** (a mesma pergunta sobre medida/compatibilidade/kit/instalação/original `SAUDE_MIN_PERGUNTAS_REPETIDAS`
> vezes, padrão 3, ou reclamação de "diferente do anunciado") e **nota baixa**. Vem com um link assinado para a página completa
> (`/relatorio/saude/AAAA-MM?t=...`, abre só aquele mês). Sem IA, sem custo de token. A ferramenta `saude_dos_produtos`
> responde "como está o produto X?" e "o que cobrar do fornecedor?".
> Teste: `GET /debug/saude-produtos?key=...&mes=2026-10` mostra o texto e o JSON; `&enviar=1` manda agora.
>

> **v1.6.0:** **bot de perguntas** vira o sexto sistema (`BOT_BASE_URL` = `https://bot.mcs.ind.br` + `BOT_API_KEY` = a
> `BOT_API_KEY` do mcs-bot). Ferramenta `bot_perguntas_estado` (perguntas por situação, pendentes recentes, tempo de
> resposta em 30 dias, envio ligado ou não, respostas prontas, correções e as pendentes com sugestão), o bot entra no
> `estado_dos_sistemas` e no panorama, e o vigia avisa quando cai o login do Mercado Livre no bot. Só `GET /api/estado`
> e `/health` passam pela trava; o painel do bot (aprovar e enviar) continua só por senha de pessoa. A planilha de
> compras do ml-analytics v51 (`planejamento_de_compras`) chega sozinha, como toda ferramenta do analytics.
>
> **v1.5.3:** o vigia distingue **"sem acesso" (403)** de "fora do ar": quando a Central (ou outro sistema) responde
> 403 é porque a versão no ar ainda não libera a consulta para o Gerente; o aviso pede o deploy, sai uma vez e não
> se repete a cada rodada.
>
> **v1.5.2:** `/debug/diagnostico/nf` agora mostra a **versão do Gerente que está no ar** e se a
> `NF_DASHBOARD_KEY` está configurada (comprimento e hash, nunca o valor), pra saber na hora se o 401 do painel
> é deploy antigo ou variável faltando/errada.
>
> **v1.5.1:** **senha do painel de vendas do nf.** O tiny-pedidos-nf protege `/api/dashboard` e `/api/sales-report`
> com uma segunda senha (`DASHBOARD_PASSWORD`, cabeçalho `x-dashboard-key`), além da `SERVICE_API_KEY`. Era isso o
> "401 do nf" no panorama e nas vendas do dia. Copie o valor para `NF_DASHBOARD_KEY` no Gerente; o erro agora diz isso.
>
> **v1.5:** **acesso de leitura a tudo.** (1) **Backup do Tiny** vira o quinto sistema (`BACKUP_BASE_URL` +
> `BACKUP_API_KEY` = a `PANEL_API_KEY` do mcs-backup-tiny 0.9.2+): ferramenta `backup_tiny_estado` (alertas da
> tela Saúde, meses coletados/conferidos, Drive, selo, exclusões, robô) e os alertas entram no panorama e no
> vigia. (2) **Central de Ocorrências completa** (Central v1.12.0 abriu as rotas para a chave da IA):
> `ocorrencias_equipe` (fila de cada pessoa), `ocorrencias_lista` com `responsavel` por nome,
> `ocorrencias_registro` (quem fez o que), `ocorrencias_detalhe` com `lancamentosMl`, e o ML da Central no
> `estado_dos_sistemas`, no panorama e no vigia. (3) `nf_buscar_pedido` acha um pedido no Tiny pelo número do
> canal; `ml_promocoes_aderidas` junta as adesões feitas pelo ml-actions. Continua somente leitura.
>
> **v1.4:** **vigia de logins.** A cada `VIGIA_MINUTOS` (padrão 30; `0` desliga) o Gerente confere os logins
> do Mercado Livre e do Tiny no ml-analytics, no tiny-pedidos-nf e no ml-actions e manda uma mensagem no
> Telegram **só quando algo muda**: login caiu, voltou, ou o serviço parou de responder (este só na
> segunda leitura seguida, para um timeout isolado não virar aviso). Sem IA, sem custo. Ao subir, avisa
> o que já está caído. `GET /debug/vigia?key=...` lê agora e mostra o estado; `&enviar=1` manda o resumo.
> A Central de Ocorrências não entra: a rota de status do ML dela é só para pessoas logadas.
>
> **v1.3:** **o Gerente entende a operação e sugere.** Três coisas: (1) **memória curta por conversa**: ele
> lembra as últimas trocas de cada chat do Telegram (`MEMORIA_TROCAS`, padrão 10, por `MEMORIA_MINUTOS`,
> padrão 180; `/esquecer` limpa), então "e ontem?" e "detalha o segundo" funcionam; (2) ferramenta
> **`panorama_da_operacao`**: um passo só que cruza os quatro sistemas (vendas de hoje e de ontem contra o
> mesmo dia da semana anterior, pedidos bloqueados e notas com erro, estoque rompido/crítico, promoções
> vencendo, perguntas sem resposta, Buy Box, ocorrências sem responsável e com prazo do ML, devoluções
> pedindo ação, logins) e devolve uma lista de pontos de atenção; (3) **roteiro novo**: como olhar a
> operação em ordem de importância, sempre comparar com o período anterior, cruzar sistemas e terminar
> com até 3 sugestões (o que fazer, por quê com o número, onde). Também: `ml_perguntas_sem_resposta`,
> `ml_promocoes_aderidas`, logins do ML e do Tiny do analytics no `estado_dos_sistemas`, e os limites
> padrão subiram (`ASSISTENTE_MAX_TOKENS` 2500, `ASSISTENTE_MAX_PASSOS` 10). Continua somente leitura.
>
> **v1.2:** **aviso diário de promoções do ML.** Todo dia às 9h (Brasília) o Gerente pergunta ao
> ml-analytics (v35+, ferramenta `promocoes_do_ml`) quais propostas de promoção do Mercado Livre
> apareceram nas últimas 24h e manda a lista pronta para os chats de `TELEGRAM_CHAT_IDS`. Sem
> proposta nova, não manda nada. Não passa pela IA (texto pronto, sem custo de token).
> `AVISO_PROMOCOES_HORA` muda a hora (0–23) ou desliga (`-1`). Para testar:
> `GET /debug/aviso-promocoes?key=SUA_SERVICE_API_KEY` mostra o texto; com `&enviar=1` manda agora.


O **Gerente** é o assistente de IA da MCS no Telegram. Ele consulta os **quatro sistemas** da
operação pelas APIs de cada um, sem acessar banco de ninguém:

| Sistema | O que o Gerente consulta |
|---|---|
| **ml-analytics** (v34+) | resumo, top anúncios, margem, reposição, notas, Buy Box, lacunas de custo, SQL, histórico, promoções do ML (v35+) — as ferramentas vêm do próprio analytics; mais perguntas sem resposta e adesões a promoções |
| **ml-actions** | fila de candidatos à recriação, histórico de recriações, diagnóstico de formato |
| **tiny-pedidos-nf** | pedidos pendentes, prévia do desconto, processados/erros, lotes, vendas do dia, painel, listas de preço |
| **Central de Ocorrências** (mcs-ocorrencias v1.12.0+) | lista de ocorrências por status/canal/responsável (inclusive a fila de uma pessoa pelo nome), detalhe de um protocolo (histórico, mensagens do ML, devolução, conta da venda, lançamentos brutos do ML), números do período, fila de devoluções, equipe com a fila de cada um, registro de atividades, conexão e faturamento do ML, último backup do banco |
| **Backup do Tiny** (mcs-backup-tiny 0.9.2+) | `backup_tiny_estado`: alertas da tela Saúde, janela, disco, últimas 24 h, fila, meses (notas no Tiny e no backup, coleta, verificação, Drive, selo), exclusões, robô |
| geral | `panorama_da_operacao`: visão geral dos cinco sistemas com pontos de atenção · `estado_dos_sistemas`: saúde, versões, logins ML/Tiny (inclusive o ML da Central), agendador de notas, backups |

## v1 = somente leitura

A trava está no código (`src/sistemas.ts`), não no comportamento do modelo:

- GET em `/api/*` e `/health` do ml-analytics, ml-actions e tiny-pedidos-nf;
- POST **só** em `/api/assistente/ferramenta/:nome` do ml-analytics (ferramentas de leitura);
- na Central de Ocorrências, só os GET de uma lista fechada (lista, detalhe, devoluções, números,
  modelos; desde a v1.5 também equipe, registro, ML, lista de backups e lançamentos do ML): download de
  backup, CSV, anexos e chaves nem saem do Gerente;
- no Backup do Tiny, só `GET /painel/api/estado` e o `ok` de `/painel/saude`;
- qualquer outra coisa é recusada antes de sair do Gerente. Os testes em `src/sistemas.test.ts`
  listam todas as rotas de escrita conhecidas e confirmam que estão bloqueadas.

Fase 2 (futura): ações com confirmação no Telegram, entrando por lista explícita de rotas.

## Requisito

O **ml-analytics precisa estar na v34 ou superior** (rota `/api/assistente/*`). Sem ela o Gerente
funciona com ml-actions e tiny-pedidos-nf e avisa que as ferramentas do analytics estão fora.

## Deploy (EasyPanel) — mesmo padrão dos outros serviços

1. Suba este repositório como `webmedula/mcs-gerente`. O push na `main` publica
   `ghcr.io/webmedula/mcs-gerente:latest` (workflow em `.github/workflows/main.yml`).
2. No EasyPanel, crie o serviço **mcs-gerente** no mesmo projeto, com essa imagem, porta **3020**
   e domínio próprio. Não precisa de volume (o Gerente não guarda dados).
3. Variáveis: ver `.env.example`. As do assistente e do Telegram são **as mesmas** que estão hoje
   no ml-analytics. As chaves `*_API_KEY` são a `SERVICE_API_KEY` de cada sistema. Se o tiny-pedidos-nf tiver
   `DASHBOARD_PASSWORD`, copie o valor para `NF_DASHBOARD_KEY` (vendas do dia e painel exigem essa segunda senha).
   Para a Central de Ocorrências, a chave **não** é a `SERVICE_API_KEY`: crie uma chave do Gerente IA
   no painel da Central (só o gerente vê essa tela), e coloque em `OCORRENCIAS_API_KEY` junto com
   `OCORRENCIAS_BASE_URL`. Sem elas o Gerente funciona normalmente, só sem ocorrências.
   Para o Backup do Tiny, defina `PANEL_API_KEY` no serviço **mcs-backup-tiny** (0.9.2+, `openssl rand -hex 24`)
   e coloque o mesmo valor em `BACKUP_API_KEY`, com `BACKUP_BASE_URL=https://backup.mcs.ind.br`. Sem elas, sem backup.
4. Confira `https://SEU-GERENTE/debug/sistemas?key=SUA_SERVICE_API_KEY` — os cinco devem dar `ok: true`.
5. Confira `https://SEU-GERENTE/debug/assistente?key=...` — provedor, modelo e ferramentas por sistema.
6. Teste sem Telegram: `https://SEU-GERENTE/debug/perguntar?key=...&q=quanto+vendemos+ontem`.

## Virada do bot (troca de webhook)

O bot é o mesmo; só muda para onde o Telegram entrega as mensagens.

1. Abra `https://SEU-GERENTE/debug/telegram/registrar?key=...` — o webhook passa a apontar pro Gerente.
2. Mande `/start` no Telegram: a resposta deve dizer **"Gerente da MCS (gerente v1 ...)"**.
3. **Voltar atrás**, se precisar: abra `/debug/telegram/registrar?key=...` no **ml-analytics** —
   ele continua com o bot antigo na v34.
4. Com o Gerente estável, a rota do Telegram sai do ml-analytics numa versão seguinte.

## Rotas

- `GET /health` — aberta: versão e se cada sistema está configurado (sem expor URL nem chave).
- `POST /telegram/webhook/:segredo` — webhook do Telegram.
- `GET /debug/sistemas` · `/debug/assistente` · `/debug/perguntar?q=` · `/debug/telegram/registrar` — exigem chave.

## Desenvolvimento

```bash
npm install
npm test        # 57 testes, sem chamar nenhum sistema real
npm run dev
```

## Histórico de versões

- **v1.5.3 (2026-11-10)** — vigia: 403 vira estado `semAcesso` (aviso único pedindo deploy da versão nova), em vez
  de "serviço fora do ar".
- **v1.5.2 (2026-11-09)** — `/debug/diagnostico/:sistema` informa `versaoDoGerente` e `cabecalhosExtras`
  (se a `NF_DASHBOARD_KEY` está configurada, com comprimento e hash).
- **v1.5.1 (2026-11-09)** — `NF_DASHBOARD_KEY`: manda o `x-dashboard-key` que o tiny-pedidos-nf exige em
  `/api/dashboard` e `/api/sales-report`; 401 dessas rotas explica a causa.
- **v1.5 (2026-11-09)** — acesso de leitura a tudo: Backup do Tiny como quinto sistema
  (`backup_tiny_estado`); equipe/fila, registro, ML e backups da Central; `nf_buscar_pedido`; adesões do
  ml-actions; Central e backup no panorama e no vigia. Pede Central v1.12.0 e mcs-backup-tiny 0.9.2.
- **v1.4 (2026-11-08)** — vigia de logins (`src/vigia.ts`): confere ML e Tiny nos serviços a cada
  `VIGIA_MINUTOS` e avisa no Telegram só quando muda; `/debug/vigia`.
- **v1.3 (2026-11-08)** — memória curta por conversa (`src/assistant/memoria.ts`, `/esquecer`);
  `panorama_da_operacao`; `ml_perguntas_sem_resposta` e `ml_promocoes_aderidas`; roteiro de como olhar a
  operação e sugerir; limites padrão maiores; logins do analytics no `estado_dos_sistemas`.
- **v1.1 (2026-11-03)** — Central de Ocorrências como quarto sistema, somente leitura: ferramentas
  `ocorrencias_lista`, `ocorrencias_detalhe`, `ocorrencias_numeros` e `ocorrencias_devolucoes`; chave
  enviada como Bearer; lista fechada de rotas GET; e-mail, telefone e dados crus do Tiny não vão pro
  modelo; a Central entra no `estado_dos_sistemas`, no `/debug/sistemas` e no diagnóstico.
- **v1 (2026-09-24)** — primeira versão. Bot migrado do ml-analytics v33, agora consultando os três
  sistemas; somente leitura; ferramentas do analytics buscadas em tempo de execução; chamadas de um
  mesmo passo em paralelo; data de hoje (Brasília) no contexto do modelo; resultado grande cortado
  com aviso; `/debug/sistemas` para testar conexão e chaves.
