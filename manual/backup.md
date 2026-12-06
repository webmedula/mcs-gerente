# Backup Tiny (mcs-backup-tiny, backup.mcs.ind.br/painel)

## [backup] Backup Tiny — como funciona
Faz backup diário das notas fiscais (XML) do Tiny para o servidor e para o Google Drive, confere mês a mês e, só
depois disso, permite excluir as notas antigas do Tiny com um robô. No Tiny ele só lê (a exclusão é pelo robô de
tela, nota a nota, com prova de cada exclusão). Login por e-mail e senha (perfis admin e consulta).
- **Backup** (início): se está tudo em dia ou com alerta, cartões por mês (coletado, conferido, selo "seguro para
  excluir"), "Fazer backup deste mês" (começa na hora), "Parar" e baixar o mês em .zip.
- **Google Drive**: a cópia externa de cada mês.
- **Exclusão**: pedir e acompanhar a exclusão de um período no Tiny, passo a passo, com uma tabela dia a dia. Só
  meses conferidos e com selo. Se o Tiny tiver menos notas que o backup, o robô para e explica; "Já excluí essas
  notas no Tiny" registra as que você apagou à mão (confira no Tiny antes).
- **Avançado**: coletas, verificações, relatórios e ajustes.
- Trabalho pesado roda de madrugada (01h às 06h). Alertas vão para o Telegram do backup.
- O imposto real das notas, usado nas abas Custos e Compras da Análise, sai daqui.
Dica: excluir no Tiny não tem volta. Só peça a exclusão de mês com selo e cópia no Drive conferida.
