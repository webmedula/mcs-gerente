# Recriar anúncios (ml-actions, actions.mcs.ind.br)

## [actions] Recriar anúncios — como funciona
Serve para uma coisa: recriar um anúncio do ML para zerar a nota das opiniões. É o único sistema que escreve
anúncio no ML, por isso fica separado e tem travas.
- Recriar só zera a nota quando a opinião é do anúncio (MLB). Em anúncio de catálogo, ou ligado a um produto de
  catálogo, a opinião é do produto e o anúncio novo nasce com as mesmas estrelas: não adianta.
- **Candidatos** vêm da Análise (nota abaixo de 4,5 com pelo menos 3 opiniões e opinião presa ao anúncio).
- Três passos, sempre nesta ordem:
  1. **Simular**: lê o anúncio, monta a cópia e pede ao ML para validar. Não muda nada. Mostra também quantas
     avaliações 5 estrelas resolveriam sem recriar.
  2. **Sondar**: cria a cópia pausada com estoque 1 e vê se o ML deu a ela um produto do usuário (MLBU) diferente.
     Diferente = recriar zera; igual = a nota viria junto, descarte.
  3. **Executar**: libera o anúncio novo com o estoque real. O antigo fica como está (pode escolher pausar ou fechar).
- Executar exige a trava RECREATE_ENABLED ligada, uma simulação de menos de 30 minutos e a confirmação.
- **Histórico** mostra o que já foi recriado. Falha no meio fica registrada como "parcial" e o sistema para,
  sem tentar desfazer sozinho.
- A adesão a promoções saiu daqui: fica na aba Promoções da Análise.
Dica: recriar perde o histórico de vendas e o posicionamento. Antes, veja se poucas avaliações boas já resolvem.
