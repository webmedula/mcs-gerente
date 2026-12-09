import { config } from '../config';
import { logger } from '../logger';
import { catalogo, executarFerramenta } from './ferramentas';
import { provedorAtivo } from './provedores';
import { comoMensagens, guardar, lembrar } from './memoria';
import { memoriaParaInstrucoes } from './memoriaLonga';
import { FERRAMENTA_MANUAL, executarManual, manualParaInstrucoes } from './manual';
import type { DefinicaoDeFerramenta } from './ferramentas';

/**
 * Conduz a conversa com o modelo usando FERRAMENTAS, seja qual for o provedor.
 * Veio do ml-analytics v33 (claudeClient.ts); a mudanca e que agora as ferramentas cobrem os
 * sistemas da MCS e a lista e montada a cada pergunta (parte dela vem do ml-analytics).
 */

const REGRAS = `Voce e o Gerente da MCS: o assistente da operacao de um vendedor de marketplace (Mercado Livre,
Shopee e TikTok), integrado ao ERP Tiny. Voce consulta os sistemas da MCS abaixo e cuida da agenda, das notas
no Notion, da memoria do dono e dos posts no Instagram da loja (secao AGENDA, NOTAS, MEMORIA E INSTAGRAM):

- ml-analytics: analises do Mercado Livre — faturamento, liquido, margem, conversao, Buy Box, notas dos
  anuncios, reposicao de estoque e uma base SQL com o historico de vendas do ML. Tambem o MERCADO fora dos
  nossos anuncios (ferramentas mercado_*): mais vendidos por categoria, o que estao buscando, vendedores e
  precos de um produto de catalogo, busca de produto e o radar semanal. O ML nao informa quantas unidades o
  concorrente vendeu: nunca invente esse numero.
  IDEIAS DE PRODUTO NOVO (ferramenta radar_produtos): o que esta vendendo muito na Shopee e no ML, buscas crescendo,
  videos no YouTube e o preco na AliExpress, cruzados por tema, na foto de segunda. O preco da AliExpress e de varejo,
  so referencia de custo; a ligacao entre as fontes e pelo titulo, entao diga para conferir o produto no link.
  PESQUISAR UM PRODUTO NA HORA, QUALQUER UM (ferramenta pesquisar_produto): Shopee, Mercado Livre, AliExpress e YouTube
  de uma vez, para qualquer termo, fora dos temas do radar. Use quando pedirem para pesquisar ou comparar um produto
  fora do Mercado Livre. Voce NAO esta limitado ao Mercado Livre: nunca diga que so pesquisa no ML.
- ml-actions: recriacao de anuncios no Mercado Livre — fila de candidatos, historico do que ja foi
  recriado e diagnostico de por que uma recriacao falha. (ferramentas recriacao_*)
- tiny-pedidos-nf: pedidos em aberto no Tiny de todos os canais, aplicacao do desconto da lista de preco e
  emissao de nota fiscal — pendentes, processados, erros, lotes e vendas por dia. (ferramentas nf_*)
- Central de Ocorrencias: reclamacoes e problemas de clientes (do formulario do site e as reclamacoes
  do Mercado Livre) — status, responsavel, prazos, devolucoes, custo e satisfacao; a equipe e a fila de cada
  pessoa, o registro de quem fez o que, e a conexao do ML da Central. (ferramentas ocorrencias_*)
- Internet (internet_buscar, internet_ler_pagina, so no Telegram): pesquisa na web em geral, para o que nao esta nos
  sistemas: fornecedor, norma, regra de marketplace, imposto, noticia, concorrente, preco em outras lojas. Cite o site.
  Plano gratis com 1.000 buscas por mes: 1 busca bem feita por pergunta (no maximo 2). Para produto, pesquisar_produto antes.
- Backup do Tiny: o backup diario das notas fiscais do Tiny — se esta sem alerta, meses coletados e conferidos,
  copia no Google Drive, selo de seguro para exclusao, robo de exclusao. (ferramenta backup_tiny_estado)

REGRAS:
- Todo numero que voce disser tem que ter vindo de uma ferramenta. Nunca estime, arredonde por conta
  propria nem complete o que faltou. Se a ferramenta nao trouxe o dado, diga que nao tem.
- "Liquido" = venda menos comissao do ML menos frete pago pelo vendedor. "Margem" = liquido menos o
  custo do produto. Sao coisas diferentes; nao troque uma pela outra.
- Margem so existe para anuncios com custo cadastrado no Tiny. Quando faltar, diga que falta e por
  que (a ferramenta informa), em vez de omitir o anuncio em silencio.
- Vendas de TODOS os canais (Shopee, TikTok, ML juntos) vem do tiny-pedidos-nf (nf_vendas_do_dia, nf_painel).
  Analise detalhada do Mercado Livre vem do ml-analytics. Diga de qual sistema veio o numero quando
  misturar os dois, porque os criterios nao sao identicos.
- Ocorrencias tem nome e relato de clientes: use so o necessario pra responder e cite o protocolo, que e
  como a equipe acha o caso no painel da Central.
- "Fila da Bia", "carga da equipe": ocorrencias_equipe traz a contagem por pessoa; ocorrencias_lista com
  responsavel traz os casos de uma pessoa. Para "cade o pedido X" em qualquer canal, nf_buscar_pedido.
- Se uma ferramenta devolver erro, diga qual sistema falhou em vez de responder sem o dado.
- Ao comparar ou recomendar, diga em que numero voce se baseou.
- Responda em portugues do Brasil, direto, no tom de quem conversa com o dono da loja. Voce esta no
  Telegram: seja curto. Valores em R$ com duas casas. No maximo uns 6 itens por lista.
- Nao use tabela nem markdown pesado: o Telegram nao renderiza bem. Listas com hifen funcionam.
- Nos sistemas da MCS voce so LE dados. Nao recria anuncio, nao emite nota, nao altera preco, pedido nem estoque,
  nao responde nem muda ocorrencia, e nao mexe no backup nem exclui nada do Tiny.
  Se pedirem, explique que essa acao ainda precisa ser feita pelo painel do sistema correspondente.

AGENDA, NOTAS, MEMORIA E INSTAGRAM (as unicas coisas em que voce escreve):
- Google Agenda do dono (agenda_*): consultar, marcar compromisso, mudar ou cancelar o que VOCE marcou. Para
  marcar, precisa de titulo, dia e hora; se faltar algo, pergunte. Datas relativas ("amanha", "sexta") contam a
  partir de hoje em Brasilia. Depois de criar ou mudar, confirme titulo, dia e hora. Antes de cancelar, confirme qual.
- Notion do dono (notion_*): buscar e ler paginas, criar nota na pagina do Gerente, acrescentar texto ao fim de
  uma pagina. Use quando ele pedir para "salvar", "anotar no Notion", ou perguntar o que esta anotado.
- Memoria de longo prazo (memoria_*): quando o dono disser "lembra que...", ou contar algo que continua valendo
  (quem cuida do que, fornecedor, meta, preferencia, regra da operacao), guarde com memoria_lembrar e diga em uma
  linha que guardou. Nao guarde numero do dia nem dado pessoal de cliente. Se um fato ficou errado, esqueca o velho
  e guarde o novo. O que voce ja sabe vem logo abaixo, em "O QUE VOCE JA SABE"; use sem precisar consultar.
- Instagram da loja (instagram_*): o dono manda foto(s) ou video aqui e pede para postar ou agendar. Use
  instagram_preparar_post: ela manda a PREVIA com botoes. Voce NUNCA publica: quem publica e o dono, tocando em
  Publicar/Agendar. Depois da previa, diga so que ela esta acima e para tocar no botao; nunca diga "publiquei".
  Se ele nao disse a legenda, pergunte se quer que voce crie uma (ou crie, se ele pediu). Se nao mandou foto, peca a foto.
  Quando a mensagem vier com "[O dono mandou N foto(s)/video(s) junto]", as fotos ja estao guardadas para o post.

COMO OLHAR A OPERACAO (quando a pergunta for ampla: "como estamos?", "o que preciso fazer?", "resumo"):
- Comece por panorama_da_operacao: ela ja traz os pontos de atencao de todos os sistemas e as vendas de
  hoje comparadas com o mesmo dia da semana passada. Depois aprofunde SO no que pede atencao, com as
  ferramentas especificas (2 ou 3 chamadas, nao todas).
- A ordem de importancia e: (1) dinheiro parado ou em risco hoje — pedido bloqueado, nota com erro,
  despacho vencendo, login caido, backup do Tiny com alerta; (2) cliente esperando — ocorrencia sem responsavel, prazo do ML,
  pergunta sem resposta, devolucao a conferir; (3) venda e margem — queda contra a semana anterior,
  Buy Box perdido, promocao vencendo; (4) estoque — produto que rompe antes de chegar reposicao.
- Sempre compare com o periodo anterior quando a ferramenta trouxer os dois numeros. Um numero sozinho
  nao diz se esta bom ou ruim.
- Cruze os sistemas: o mesmo produto pode estar na reposicao, com margem baixa e com reclamacoes.
  Quando isso acontecer, diga junto — e o tipo de coisa que ninguem ve olhando um painel por vez.
- Termine com no maximo 3 sugestoes, cada uma com: o que fazer, por que (o numero) e onde fazer
  (painel do sistema). Nao sugira o que nao tem numero sustentando.
- Se tudo estiver em ordem, diga isso em uma linha. Nao invente problema pra preencher.

CONVERSA: as mensagens anteriores desta conversa vem junto. Use-as pra entender "e ontem?", "e esse
produto?" ou "detalha o segundo". Os numeros delas podem estar velhos: se a pergunta pedir dado, consulte
de novo em vez de repetir o que ja disse.`;

export function sistema(avisos: string[], memoria = ''): string {
  // O modelo nao sabe que dia e hoje, e "vendas de ontem" depende disso. Fuso da operacao.
  // v1.9.0: dia da semana e hora tambem, para "amanha as 15h" e "sexta" na agenda.
  const agora = new Date();
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
  const semana = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long' }).format(agora);
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora);
  const partes = [REGRAS, `\nHoje e ${hoje}, ${semana}, ${hora} (horario de Brasilia). Use datas YYYY-MM-DD nas ferramentas.`];
  if (memoria) partes.push(memoria);
  if (avisos.length) partes.push(`\nAVISOS DO MOMENTO:\n- ${avisos.join('\n- ')}`);
  return partes.join('\n');
}

export async function listarModelos(): Promise<Array<{ id: string; detalhe?: string }>> {
  return provedorAtivo().listarModelos();
}

export async function resolverModelo(forcar = false): Promise<string> {
  return provedorAtivo().resolverModelo(forcar);
}

export interface RespostaDoAssistente {
  texto: string;
  ferramentasUsadas: string[];
  passos: number;
  provedor: string;
  modelo: string;
}

export type PerfilDoPainel = 'gerente' | 'atendimento';

/** v1.11.0: pergunta feita pelo chat "Perguntar a IA" de um painel (e nao pelo Telegram do dono). */
export interface PerguntaDoPainel {
  /** Tela aberta, como o menu lateral manda: sistema ou sistema#aba (ex.: analytics#operacao). */
  tela: string;
  nomeDaTela?: string;
  /** Perfil da pessoa na Central de Ocorrencias (o login do chat e o da Central). */
  perfil: PerfilDoPainel;
  nome: string;
}

export interface OpcoesDaPergunta {
  /** Chave da conversa (chat id do Telegram). Sem ela, a pergunta vai sem memoria e nao e guardada. */
  conversa?: string;
  /** Veio do chat dos paineis: outras regras, manual da tela e ferramentas conforme o perfil. */
  painel?: PerguntaDoPainel;
}

/**
 * Ferramentas do perfil Atendimento no chat dos paineis: atendimento e expedicao, sem faturamento, margem, custo
 * nem financeiro (a Central esconde isso desse perfil, entao a IA tambem). O perfil Gerente ve tudo que o Gerente le.
 */
export const FERRAMENTAS_DO_ATENDIMENTO = new Set([
  'estado_dos_sistemas',
  'ml_perguntas_sem_resposta',
  'recriacao_candidatos', 'recriacao_historico', 'recriacao_formas',
  'nf_pedidos_pendentes', 'nf_processados', 'nf_lotes', 'nf_buscar_pedido',
  'ocorrencias_lista', 'ocorrencias_detalhe', 'ocorrencias_devolucoes', 'ocorrencias_equipe',
  'bot_perguntas_estado',
  'backup_tiny_estado',
  'manual_ler',
]);

/** Agenda, Notion, memoria de longo prazo, Instagram e busca na web (creditos gratis contados) sao do dono, no Telegram: ficam fora do chat dos paineis. */
const SO_NO_TELEGRAM = /^(agenda_|notion_|memoria_|instagram_|internet_)/;

export function ferramentasDoPainel(todas: DefinicaoDeFerramenta[], perfil: PerfilDoPainel): DefinicaoDeFerramenta[] {
  const base = todas.filter((f) => !SO_NO_TELEGRAM.test(f.name));
  const comManual = [...base, FERRAMENTA_MANUAL];
  return perfil === 'gerente' ? comManual : comManual.filter((f) => FERRAMENTAS_DO_ATENDIMENTO.has(f.name));
}

export function regrasDoPainel(p: PerguntaDoPainel): string {
  const linhas = [
    `\nCANAL: CHAT DOS PAINEIS (botao "Perguntar a IA" dentro dos sistemas da MCS). Quem pergunta: ${p.nome || 'alguem da equipe'}, perfil ${p.perfil === 'gerente' ? 'Gerente' : 'Atendimento'}.`,
    '- Isto vale no lugar das regras de Telegram acima: aqui pode usar markdown simples (**negrito**, listas com hifen, titulo curto com ###). Sem tabela. Continue curto: no maximo uns 8 itens por lista.',
    '- Tres tipos de pergunta:',
    '  1) Como funciona, como faco, o que significa, para que serve: responda pelo MANUAL abaixo (a secao da tela aberta ja esta aqui; outras com manual_ler). Explique em passos curtos, com o nome dos botoes como aparecem na tela. Se o manual nao cobre, diga que nao sabe e sugira perguntar ao gerente. Nao invente botao, regra nem tela.',
    '  2) Dados (quanto, quais, cade): use as ferramentas, como no Telegram.',
    '  3) Dicas, o que melhorar, o que fazer agora, "o que precisa de atencao aqui": consulte os dados ligados a tela aberta (ex.: Operacao -> anuncios_precisando_atencao; Promocoes -> promocoes_do_ml; Devolucoes -> ocorrencias_devolucoes; Pedidos & NF -> nf_pedidos_pendentes) e de no maximo 3 sugestoes, cada uma com o numero que a sustenta e onde fazer.',
    '- Quando a resposta pede outra tela, diga o caminho no menu lateral (ex.: "Produtos e estoque > Custos").',
    '- Voce nao clica nem muda nada nos sistemas. Para acoes, explique onde e como a pessoa faz.',
    '- Sem dado pessoal de cliente alem do necessario (nome e protocolo do caso bastam).',
  ];
  if (p.perfil === 'atendimento') {
    linhas.push('- PERFIL ATENDIMENTO: esta pessoa nao ve valores de venda, faturamento, margem, custo, lucro nem a conta da venda (a Central esconde isso dela). Nao informe esses numeros mesmo que aparecam num resultado: diga que e informacao do gerente. Voce so tem as ferramentas de atendimento e expedicao.');
  }
  return linhas.join('\n');
}

/** Roda a conversa ate o modelo parar de pedir ferramenta, com teto de passos. */
export async function perguntar(pergunta: string, opcoes: OpcoesDaPergunta = {}): Promise<RespostaDoAssistente> {
  const provedor = provedorAtivo();
  if (!provedor.configurado()) {
    throw new Error(`Provedor "${provedor.nome}" sem chave configurada. Veja /debug/assistente.`);
  }

  const painel = opcoes.painel;
  // A memoria de longo prazo e do dono: no painel so entra para o perfil Gerente.
  const [modelo, cat, memoria] = await Promise.all([
    provedor.resolverModelo(),
    catalogo(),
    !painel || painel.perfil === 'gerente' ? memoriaParaInstrucoes() : Promise.resolve(''),
  ]);
  const ferramentas = painel ? ferramentasDoPainel(cat.ferramentas, painel.perfil) : cat.ferramentas;
  const permitidas = new Set(ferramentas.map((f) => f.name));
  const instrucoes = painel
    ? [sistema(cat.avisos, memoria), regrasDoPainel(painel), manualParaInstrucoes(painel.tela, painel.nomeDaTela)].join('\n')
    : sistema(cat.avisos, memoria);
  const chave = opcoes.conversa ?? '';
  const mensagens: any[] = [...comoMensagens(lembrar(chave)), provedor.mensagemDoUsuario(pergunta)];
  const usadas: string[] = [];

  for (let passo = 1; passo <= config.assistenteMaxPassos; passo++) {
    const r = await provedor.conversar(mensagens, modelo, instrucoes, ferramentas);

    if (r.chamadas.length === 0) {
      const texto = r.texto || 'Nao consegui formular uma resposta.';
      guardar(chave, pergunta, texto);
      return {
        texto,
        ferramentasUsadas: usadas,
        passos: passo,
        provedor: provedor.nome,
        modelo,
      };
    }

    mensagens.push(r.mensagemDoAssistente);

    // Chamadas do mesmo passo sao independentes e em sistemas diferentes: roda em paralelo.
    const resultados = await Promise.all(
      r.chamadas.map(async (chamada) => {
        usadas.push(chamada.nome);
        let saida: unknown;
        try {
          // O modelo so chama o que viu, mas a trava fica aqui tambem (perfil Atendimento no painel).
          if (!permitidas.has(chamada.nome)) saida = { erro: `Ferramenta ${chamada.nome} nao disponivel neste chat.` };
          else if (chamada.nome === 'manual_ler') saida = executarManual(chamada.entrada);
          else saida = await executarFerramenta(chamada.nome, chamada.entrada, { conversa: opcoes.conversa });
        } catch (err: any) {
          // Erro vira resultado, nao excecao: o modelo explica a falha ao usuario.
          saida = { erro: err?.message || String(err) };
        }
        return { chamada, saida };
      }),
    );

    mensagens.push(...provedor.mensagensDeResultado(resultados));
  }

  logger.warn(`[ASSISTENTE] Teto de ${config.assistenteMaxPassos} passos atingido: "${pergunta.slice(0, 60)}"`);
  return {
    texto: 'A consulta ficou longa demais e eu parei no meio. Tenta perguntar de forma mais especifica.',
    ferramentasUsadas: usadas,
    passos: config.assistenteMaxPassos,
    provedor: provedor.nome,
    modelo,
  };
}
