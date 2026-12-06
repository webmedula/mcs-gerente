# Pedidos & NF, Etiquetas e Dashboard (tiny-pedidos-nf, nf.mcs.ind.br)

## [pedidos] Pedidos & NF
Aplica o desconto real da lista de preço do canal (Shopee, Mercado Livre, TikTok) nos pedidos em aberto do Tiny
e gera + emite a nota fiscal na SEFAZ, mantendo o vínculo com o marketplace.
- Topo: conexão com o Tiny e com o ML ("Reconectar Tiny" se cair) e a chave de acesso do painel.
- **Listas de preço detectadas**: o desconto que será aplicado em cada canal, lido ao vivo do Tiny.
- **Agendamento automático**: liga e define de quantos em quantos minutos o sistema processa sozinho.
- **Pedidos em aberto**: filtros por canal, envio (prontos para NF, liberados agora pelo ML, próxima coleta,
  aguardando ML), coleta e prazo de despacho (vence hoje/atrasado, até amanhã, 3 e 7 dias).
- **Processar** (um) ou **Processar selecionados** (lote). O resultado aparece embaixo. Pedido já processado não é
  reprocessado sozinho; use Processar para forçar.
- Erro comum: nota rejeitada pela SEFAZ ou lista de preço não achada. O motivo aparece no resultado e no Dashboard
  (Erros de processamento hoje); corrija no Tiny e processe de novo.
Dica: comece pelo filtro "Vence hoje / atrasado" para não perder prazo de despacho.

## [etiquetas] Etiquetas de envio
Espelho da Separação de mercadorias do Tiny, só consulta. Mostra as abas (aguardando separação, em separação,
separadas) com contagem e, em cada pedido: nota, nº no canal, pedido, destinatário, UF, cidade, forma de envio,
data e a situação da etiqueta (disponível, impressa, aguardando, sem expedição).
- A etiqueta só aparece quando o pedido está numa expedição criada no Tiny (no ML, quando o envio está pronto para
  imprimir). Pedido sem expedição sai da lista e volta sozinho quando a expedição for criada no Tiny.
- Busca sozinha às 8h, 12h e 18h; "Atualizar" busca na hora (a tela mostra o passo).
- Filtros por período, forma de envio, etiqueta e busca; ordenar com produtos iguais juntos.
- **Imprimir etiquetas** junta várias num PDF (produtos iguais em sequência) e já marca como impressas.
  "Voltar para não impressas" desfaz a marca. Concluir a expedição continua sendo no Tiny.
- "Gerar diagnóstico" mostra o que o Tiny respondeu em cada passo, para quando algo não aparece.

## [dashboard] Dashboard
Vendas de todos os canais (protegido por uma senha própria): saúde da operação, erros de processamento de hoje,
vendas por hora, evolução diária (7 ou 30 dias), participação por canal e produtos mais vendidos (dos pedidos
processados por este sistema). Exportar CSV.
