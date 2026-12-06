# Análise de Mercado (ml-analytics, analytics.mcs.ind.br)

## [analytics] Análise de Mercado — como funciona
Painel só de leitura do Mercado Livre (com dados do Tiny e das notas do backup). Cada tela do menu lateral
nos grupos Vendas ML, Produtos e estoque e Crescimento é uma aba daqui; o endereço guarda a aba
(analytics.mcs.ind.br/#operacao). A única escrita no ML deste sistema é aderir a promoção na aba Promoções.
- Para abrir pela primeira vez no navegador: botão "🔑 Chave" e colar a chave de acesso (fica guardada só naquele navegador).
- "Conectar ao Mercado Livre" aparece quando o login do ML caiu: clique e autorize.
- "Tiny desconectado · Reconectar o Tiny" no topo (ou nos erros de Custos e Compras): abra
  analytics.mcs.ind.br/oauth/tiny/login e autorize de novo.
- As varreduras rodam sozinhas em segundo plano (catálogo e conversão a cada 6h, notas a cada 12h, foto dos
  anúncios todo dia às 6h, promoções a cada 6h). Logo depois de um deploy algumas telas aparecem vazias até a
  primeira varredura terminar.
- "Atualizar" relê a tela; "Exportar CSV" baixa a tabela aberta.

## [analytics#hoje] Hoje (Buy Box do catálogo)
Mostra os anúncios de catálogo e se a MCS está ganhando, empatada ou perdendo a página do produto (Buy Box).
- Visão geral: quantos anúncios ganham, perdem e o faturamento em risco.
- "Anúncios perdendo por falta de cada vantagem": o ML diz por que você perde (preço, frete grátis, Full,
  parcelamento, reputação). A vantagem que mais aparece é a que recupera mais Buy Box sem baixar preço.
- "É preço — baixe para ganhar": o ML informa o "preço para ganhar"; compare com a margem antes de baixar.
- Clique num anúncio para ver o detalhe.
Dica: comece pelos que mais vendem e perdem por uma vantagem que não é preço (ex.: ativar Full ou frete grátis).

## [analytics#operacao] Operação
As métricas da Gestão de anúncios do ML guardadas por dia.
- Escolha 7 ou 30 dias (termina ontem) contra o período anterior: faturamento, pedidos, unidades, ticket,
  visitas, conversão, líquido e lucro (só onde há custo).
- Gráfico de 60 dias de faturamento e visitas; "Saúde dos anúncios" (foto do dia); "Anúncios que mais faturaram".
- **Anúncios que precisam de atenção**: o mais grave primeiro, com o motivo e o que fazer: sem estoque, estoque
  acabando, prejuízo, margem baixa, perdendo no catálogo, vendas/visitas/conversão caindo, muita visita e pouca
  venda, experiência de compra ruim, qualidade baixa. Clique para ver a evolução por dia.
- "Tirar foto agora" tira a foto dos anúncios na hora (leva alguns minutos, mostra "X de Y").
Leitura rápida: muita visita e pouca venda = preço, foto ou reputação; poucas visitas = posicionamento
(título, categoria, catálogo, anúncio patrocinado).

## [analytics#desempenho] Desempenho
Desempenho por anúncio, ordenado por quanto cada um deixou no período (líquido).
- Colunas de visitas, vendas, conversão, comissão, frete, líquido de 7 e 30 dias e o ritmo.
- "% acum." mostra quantos anúncios fazem a maior parte do resultado (curva ABC).
- Líquido ainda não desconta o custo do produto: não é lucro. Avisos de frete pendente ou comissão faltando
  deixam o líquido otimista até a próxima varredura.
- Também mostra a fila de anúncios com nota baixa (candidatos à recriação) com o líquido em risco e o link
  para o painel de recriação.

## [analytics#promocoes] Promoções
As propostas de promoção do ML (as mesmas da tela de promoções do vendedor), por anúncio.
- Cada anúncio mostra a promoção EM VIGOR e as propostas: Ativa (define o preço), Programada (vai começar) e
  Nova proposta. Colunas: preço proposto, parte que o ML banca (~ aproximada), **você recebe** e a diferença
  por venda contra hoje ("vs. hoje"), e "Lucro / venda" quando há custo.
- Filtros: Vale a pena aderir, ML banca parte, relâmpago, novas (24h), já participando, Já no melhor, Sem
  promoção ativa, Sem nenhuma oferta do ML, Dão prejuízo. Ordenação por maior ganho, prazo para aderir ou nome.
- **Participar**: simula a adesão (preço final, desconto, parte do ML) e só adere depois de confirmar. Precisa
  da trava PROMOCOES_ENABLED ligada no serviço. A relâmpago co-participada (SMART_LIGHTNING) se adere pela tela do ML.
- **Adesão automática** tem duas chaves separadas: Simulação (anota o que aderiria e calcula quanto teria
  ganhado) e Aderir sozinho (adere de verdade depois de cada varredura). Regra padrão: só quando rende pelo menos
  R$ 0,50 a mais por venda que hoje; nunca o que dá prejuízo ou muda o preço; uma por anúncio. Recomenda-se
  deixar a simulação rodando alguns dias antes de ligar o Aderir sozinho.
- "Varrer agora" refaz a leitura (1 a 3 minutos).
Dica: proposta com preço acima do atual "não muda" nada (o ML aplica o menor preço).

## [analytics#acompanhamento] Acompanhamento de promoções
O que pede ação nas promoções:
- **Vence em breve**: agrupado por promoção e dia do fim; ao abrir, a melhor substituta de cada anúncio.
  "Coberta" (cinza) = já existe programada que começa logo depois.
- **Ficou sem promoção**: tinha ativa ou programada e não tem mais.
- **Prazo para aderir acabando**: proposta interessante (ML banca parte ou não reduz o que você recebe) com prazo curto.
- **Sem data de fim**: ativas sem fim informado.
O Gerente avisa no Telegram às 9h o que venceu ou vai vencer.

## [analytics#reposicao] Reposição (O que comprar)
Produtos do Mercado Livre que vão acabar: estoque atual, vendas recentes, quantos dias de estoque restam e a
sugestão de reposição. Serve para o dia a dia (reabastecer o Full ou o depósito). Para a importação da China,
somando todas as lojas, use a aba Compras.

## [analytics#compras] Compras (planejamento da importação)
Planejamento da próxima importação por produto (SKU), somando todas as lojas.
- Vendas por mês vêm das notas fiscais de saída guardadas no Backup (kit conta nos componentes); estoque e
  custo vêm do Tiny; também a última nota de importação.
- Situação de cada produto: em falta, pedir já, pedir em breve, em dia, excesso, parado. Mostra dias de estoque,
  quando acaba, data limite para pedir, quantidade sugerida, investimento e dinheiro parado.
- Editáveis na tela: prazo da importação (padrão 90 dias), quantos dias cada pedido cobre (90) e folga (30).
  "Recalcular" refaz a conta com esses números; "Refazer agora" relê os dados.
- Erro de Tiny: reconectar o Tiny (link no topo). Sem vendas por mês: conferir se o Backup está ligado à Análise.

## [analytics#custos] Custos (diagnóstico de custos e margem)
- Topo: quanto do faturamento tem custo no Tiny, o imposto real que saiu nas notas de venda (lido do Backup),
  produtos com custo do Tiny longe da nota de importação, preço de custo × custo médio divergentes e kits sem custo.
- Tabela dos anúncios que mais faturam (50): preço e preço em promoção, tipo (Clássico/Premium), tarifa e frete,
  você recebe, visitas, vendas e conversão de 7 dias, estoque, qualidade e **Margem / venda** (você recebe −
  custo − imposto). Margem % = margem ÷ preço. * = média de 30 dias quando falta o dado de hoje.
- O custo vem do produto do Tiny vinculado ao anúncio (aprendido dos pedidos). **Clique no custo** para digitar
  um custo que vale no lugar do Tiny: para o produto (todos os anúncios do SKU) ou só para aquele anúncio. O Tiny
  não é alterado. Esse custo vale também nas promoções, na Central e no Gerente.
- "Refazer agora" monta o diagnóstico de novo (lê ML, Tiny e notas; pode levar um minuto).

## [analytics#radar] Radar de produtos
Ideias de produto novo para vender. Toda segunda de manhã guarda, para cada tema (pet, casa, cozinha...,
editáveis na aba), os mais vendidos da Shopee, os mais pedidos da AliExpress (preço na origem), os mais vendidos e
as buscas em alta da categoria do ML e vídeos do YouTube dos últimos 30 dias. Cruza pelo título: quanto mais
fontes apontam o mesmo produto, mais pontos.
- Com a foto anterior mostra vendidos na semana (Shopee) e quem entrou ou subiu no ML.
- O preço da AliExpress é de varejo, só referência de custo. A ligação entre as fontes é pelo título: confira o
  produto no link antes de decidir. O ML não informa quantas unidades o concorrente vendeu.
- Fonte sem credencial fica desligada (Shopee e AliExpress pedem conta de afiliado).

## [analytics#videos] Vídeos dos anúncios
Faz um vídeo vertical de 12 a 20 segundos com as fotos do anúncio: título, até 4 benefícios, logo e música.
- Escolha o anúncio (lista dos que mais vendem), revise o texto, gere, assista e baixe.
- Sem preço, promoção, frete ou contato: o ML recusa clip com isso ("mostrar o preço" só para Shopee e redes).
- Marque "publicado" no dia em que subir o vídeo no ML, para a aba comparar a conversão antes e depois.
