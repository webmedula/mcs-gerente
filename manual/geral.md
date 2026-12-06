# Manual dos sistemas da MCS — visão geral

Formato: cada seção começa com "## [id] Título". O id é a tela (sistema ou sistema#aba) que o chat
do painel usa para achar a explicação certa. Para mudar o que a IA explica, edite estes arquivos.

## [geral] Os sistemas da MCS e como eles se ligam
A MCS Brasil vende produtos importados (casa, pet, ferramentas, iluminação, acessórios) no Mercado Livre,
na Shopee e no TikTok Shop. O ERP é o Tiny (Olist ERP): pedidos, notas fiscais, estoque e custo ficam lá.
Os sistemas internos ficam todos no menu lateral, em grupos:

- Atendimento: **Ocorrências** (Central de Ocorrências, atendimento.mcs.ind.br/painel) — reclamações e
  devoluções de clientes; **Perguntas do ML** (bot.mcs.ind.br) — respostas às perguntas dos anúncios.
- Vendas ML (dentro da Análise de Mercado, analytics.mcs.ind.br): Hoje, Operação, Desempenho, Promoções, Acompanhamento.
- Produtos e estoque (também na Análise): Reposição, Compras, Custos.
- Crescimento: Radar de produtos e Vídeos (na Análise) e **Recriar anúncios** (actions.mcs.ind.br).
- Expedição (nf.mcs.ind.br): **Pedidos & NF** (desconto da lista de preço + nota fiscal), **Etiquetas** e **Dashboard**.
- Segurança: **Backup Tiny** (backup.mcs.ind.br/painel) — cópia das notas fiscais do Tiny.
- app.mcs.ind.br é só a porta de entrada, com um cartão para cada sistema.
- O **Gerente IA** é o assistente: no Telegram do dono e no botão "Perguntar à IA" de cada painel.

Caminho de um pedido: a venda entra no canal → o Tiny importa o pedido → o Pedidos & NF aplica o desconto
da lista de preço do canal e emite a nota → a Separação do Tiny e a tela Etiquetas cuidam da etiqueta e do
despacho → se o cliente reclama ou devolve, o caso cai na Central de Ocorrências → o Backup guarda as notas.

Cada sistema tem o seu login (chave de acesso ou e-mail e senha). Mexer em um não derruba o outro: a
emissão de nota (Pedidos & NF) fica separada da análise de propósito.

## [glossario] Palavras que aparecem nos painéis
- **Bruto / faturamento**: preço de venda × unidades.
- **Líquido**: venda menos comissão (tarifa) do ML menos frete pago pelo vendedor. Ainda não desconta o custo.
- **Margem / lucro**: líquido menos o custo do produto (do Tiny ou digitado na aba Custos) e, quando disponível,
  o imposto real das notas. Só existe para anúncio com custo cadastrado.
- **Você recebe**: preço − tarifa − frete, por venda (mesma conta da tela do ML).
- **Conversão**: vendas ÷ visitas.
- **Buy Box / catálogo**: no anúncio de catálogo, vários vendedores disputam a mesma página do produto; quem
  "ganha" aparece no botão de comprar. "Preço para ganhar" é o que o ML sugere.
- **Full**: estoque guardado no depósito do ML. **Depósito**: a MCS envia.
- **MLB**: código do anúncio no ML. **SKU**: código do produto no Tiny. Vários anúncios podem ter o mesmo SKU.
- **Kit**: produto do Tiny montado com outros (componentes); custo e estoque vêm dos componentes.
- **Protocolo** (MCS-AAAAMMDD-XXXXXX): número de um caso na Central de Ocorrências.
- **Carrinho (pack)**: compra com vários itens no ML; a tela do ML mostra o nº do carrinho, não o da venda.
- **Relâmpago, campanha, co-participação**: tipos de promoção do ML. Na co-participação o ML banca parte do desconto.
- "—" num painel quer dizer que falta o dado, não que é zero.

## [gerente] O assistente (Gerente IA)
- Lê os dados de todos os sistemas para responder: vendas, margem, estoque, promoções, ocorrências, pedidos,
  notas, backup e perguntas do ML. Os números vêm sempre de uma consulta na hora.
- Nos sistemas da MCS ele só LÊ. Não emite nota, não recria anúncio, não adere promoção, não muda preço,
  estoque, pedido nem ocorrência. Essas ações são feitas no painel de cada sistema.
- No Telegram (só o dono) ele também cuida da agenda, do Notion e da memória de longo prazo.
- No botão "Perguntar à IA" ele sabe em que tela você está, explica a tela e dá dicas com os dados reais.
  Quem tem perfil Atendimento na Central vê só a parte de atendimento e expedição, sem valores de venda e margem.
- O login do chat é o mesmo e-mail e senha da Central de Ocorrências.
