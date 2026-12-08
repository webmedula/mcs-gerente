# Central de Ocorrências (mcs-ocorrencias, atendimento.mcs.ind.br/painel)

## [ocorrencias] Central de Ocorrências — como funciona
Onde a equipe trata reclamações, problemas e devoluções de clientes de todos os canais.
- Entradas: o **formulário do site** (o cliente recebe um protocolo MCS-... e acompanha pela consulta pública;
  os QR codes dos encartes abrem o formulário já no canal) e as **reclamações do Mercado Livre**, trazidas
  sozinhas pela conexão do ML (em Equipe).
- Perfis: **Gerente** vê tudo (custos, conta da venda, números, equipe). **Atendimento** vê a própria fila e a aba
  Devoluções, sem custos e valores; acha outros casos pela busca.
- Login por e-mail e senha (mínimo 10 caracteres). "Esqueci minha senha" manda um link que vale 1 hora.
  O mesmo e-mail e senha entram no chat "Perguntar à IA".
- Status de um caso: novo → em andamento → aguardando cliente → resolvida (o cliente do formulário recebe e-mail
  quando resolve, e depois a pesquisa de satisfação).
- Avisos: Telegram com relatório de devoluções às 9h e 17h; e-mail de ocorrência nova e prazo do ML acabando
  (ligar em Minha conta).

## [ocorrencias#ocorrencias] Ocorrências (lista e tela do caso)
- A lista abre em **Para tratar** (casos do site e casos do ML em que alguém já mexeu). O resto do ML fica em
  **Acompanhando no ML** (o ML ainda está conduzindo).
- Filtros: canal, origem (site ou ML), status, responsável (Minha fila, Sem fila), pendência com o ML (aguardando
  retorno, ML creditou, ML negou). Busca por protocolo, pedido, comprador ou código de rastreio/etiqueta.
- Clique no caso para abrir ao lado. Em cima ficam o produto e o pedido no Tiny; depois o quadro de ações (status,
  responsável, "Enviar para a fila de", anotação interna, resposta ao cliente ou ao comprador do ML, modelos de
  resposta), a conversa, a devolução e a **Conta da venda** (recolhida, só gerente).
- **Conta da venda**: segue o "Recebimento" do ML linha a linha, só com dados reais do ML (pagamento no Mercado
  Pago e faturamento). Faixa "provisório" = o ML ainda não fechou (dinheiro retido, faturamento não lido ou
  devolução aberta). Faixa "Conferir conta" = algo pede olho humano. Botão "Atualizar do Mercado Livre" relê.
- "Procurar de novo no Tiny" quando o pedido não foi achado (o Tiny guarda o nº da venda, do carrinho ou S+envio).
- Desfecho: nos casos do ML só Disputa ganha, Disputa perdida, Em análise, Finalizado sem disputa ou Abrir chat com
  o Mercado Livre; nos outros canais a lista completa. Custo do desfecho só para gerente.
- Exportar CSV (só gerente).

## [ocorrencias#devolucoes] Devoluções
Devoluções do Mercado Livre. Em **Para tratar** ficam as bipadas, trazidas para tratar ou já mexidas.
- **Bipar pacote**: leia com o leitor a etiqueta do pacote que chegou (aceita o QR do ML e o "Ref. ID"). O bipe abre o
  caso e marca a devolução como recebida. Se a etiqueta não for achada (o ML não mostra a etiqueta de volta de
  entrega não realizada), aparece a lista de candidatas: clique na venda certa ou digite a venda; da próxima vez a
  etiqueta já fica ligada.
- Cartões do topo filtram por desfecho (Sem desfecho, Disputa ganha...) e "Conferir conta".
- O caso com devolução abre em duas abas:
  - **Conferência**: produto e itens do Tiny (kit aberto em componentes), marcar o que voltou **por unidade**
    (boa, com defeito, não voltou, ou "Cliente ficou com o item"), custos desta venda e o desfecho. Um botão
    **Salvar** grava tudo e relê o ML. Perda é calculada pelas unidades com defeito ou que não voltaram.
  - **Detalhes do caso**: o resto (conversa, histórico, ML).
- Depois de conferir: botão de **entrada no estoque do Tiny** (manual) para as unidades boas e criar a **nota de
  entrada da devolução** no Tiny (natureza devolução de venda dentro do estado; revise no Tiny antes de emitir).
- Etiqueta da devolução: só entra na conta o que o ML cobrou no faturamento ou o que a equipe digitou.
- **Análise de qualidade (Inmetro)**: em "Como o produto voltou", escolher **Voltou com defeito de funcionamento** abre o
  quadro com modelo/lote, risco à segurança (Sim/Não/Em análise), solução ao consumidor, análise do defeito, tratativa com
  o fabricante (inclui "Ação corretiva implementada"), ação corretiva e verificação de eficácia, e **arquivos da tratativa
  com o fornecedor** (conversas, e-mails, laudos; enviam na hora). Risco "Sim": separar o produto. Cada mudança fica no
  **Histórico da tratativa**, guardado por pelo menos 1 ano (o caso não pode ser excluído antes; "Remover" arquivo só tira
  da lista). Botões **Relatório de qualidade** e **Histórico de qualidade** na aba Devoluções baixam planilhas para o
  Inmetro. O Gerente avisa no Telegram quem fala com o fabricante quando aparece um caso novo.
Dica: bipe assim que o pacote chegar; caso parado em "Para tratar" sem conferência segura o desfecho e o custo.

## [ocorrencias#equipe] Equipe (só gerente)
- **Mercado Livre**: conectar a conta do ML que traz as reclamações.
- **Usuários**: criar pessoa (perfil Atendimento ou Gerente), desativar, trocar perfil.
- **Chaves do Gerente IA**: chave mcsia_ que o Gerente usa para ler a Central (aparece só uma vez ao gerar).
- **Modelos de resposta**: textos prontos com {nome}, {protocolo} e {pedido}.
- QR codes por canal, Backup do banco (diário; baixe e guarde fora do servidor de vez em quando) e Registro de
  atividades (logins, IP novo, trocas de senha, exclusões; IP novo e senhas erradas avisam no Telegram).

## [ocorrencias#numeros] Números (só gerente)
Ocorrências por semana, por canal, assunto e origem, desfecho das resolvidas, satisfação dos clientes e a
**Conta das reclamações do ML**: quanto as reclamações custaram (tarifa, envios, reembolso, menos o vendido e os
créditos do ML, mais o produto perdido), por mês, por produto e por assunto. Escolha o período (7 dias a 1 ano).
Dica: produto que aparece no topo de custo e de reclamação é candidato a cobrar o fornecedor ou corrigir o anúncio.
