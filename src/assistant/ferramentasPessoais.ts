import type { DefinicaoDeFerramenta } from './ferramentas';
import { agendaConfigurada, alterarEvento, cancelarEvento, criarEvento, FUSO, listarEventos } from '../integracoes/google';
import { acrescentar, buscar, criarNota, lerPagina, notionConfigurado } from '../integracoes/notion';
import { cancelarAgendado, estadoDaConta, listarPosts, prepararPost } from '../postagens';
import { instagramConfigurado } from '../integracoes/instagram';
import { buscarNaInternet, internetConfigurada, lerPaginasDaInternet } from '../integracoes/internet';
import { CATEGORIAS, esquecerFato, lembrarFato, listarFatos, ondeFicaAMemoria } from './memoriaLonga';

/**
 * FERRAMENTAS DE AGENDA, NOTAS E MEMORIA (v1.9.0).
 *
 * Diferente das ferramentas dos sistemas da MCS (que continuam SO LEITURA, trava em sistemas.ts), aqui o Gerente
 * ESCREVE: cria evento no Google Agenda, cria nota no Notion e guarda fatos na memoria. Sao coisas do dono, faceis de
 * desfazer, e cada uma tem sua trava (agenda: so altera/cancela o que o Gerente criou; Notion: so ve o que foi
 * compartilhado com a integracao e nao apaga pagina).
 */

/** v1.13.0: de qual conversa veio o pedido (chat id do Telegram). O Instagram precisa para mandar a previa. */
export interface ContextoDaFerramenta {
  conversa?: string;
}

export interface FerramentaPessoal {
  sistema: 'agenda' | 'notion' | 'memoria' | 'instagram' | 'internet';
  definicao: DefinicaoDeFerramenta;
  executar: (entrada: any, contexto?: ContextoDaFerramenta) => Promise<unknown>;
}

const hojeEmBrasilia = (deslocDias = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date(Date.now() + deslocDias * 86400000));
const dia = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const textoOuNada = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const HORARIO = 'Data "YYYY-MM-DD" (dia inteiro) ou data e hora "YYYY-MM-DDTHH:MM", horario de Brasilia.';

export const FERRAMENTAS_PESSOAIS: FerramentaPessoal[] = [
  // ---------------------------------------------------------------- memoria
  {
    sistema: 'memoria',
    definicao: {
      name: 'memoria_lembrar',
      description: 'Guarda um fato duradouro na memoria de longo prazo (vale para todas as conversas futuras). Use quando o dono pedir ' +
        '("lembra que...", "anota que...") ou quando ele disser algo que continuara verdade: quem cuida do que, fornecedor, meta, ' +
        'preferencia de como quer as respostas, regra da operacao. NAO guarde numero do dia (vendas, estoque), que envelhece. ' +
        'Uma frase curta e autoexplicativa por fato (ex.: "A Bia cuida das ocorrencias da Shopee").',
      input_schema: {
        type: 'object',
        properties: {
          fato: { type: 'string', description: 'O fato em uma frase que faca sentido sozinha.' },
          categoria: { type: 'string', enum: [...CATEGORIAS] },
        },
        required: ['fato'],
      },
    },
    async executar(e) {
      const r = await lembrarFato(e?.fato, e?.categoria);
      return { guardado: !r.jaSabia, jaSabia: r.jaSabia, fato: r.fato, onde: r.onde === 'notion' ? 'Notion (banco Memoria do Gerente)' : 'arquivo do Gerente' };
    },
  },
  {
    sistema: 'memoria',
    definicao: {
      name: 'memoria_listar',
      description: 'Lista o que esta na memoria de longo prazo, com id. Use para "o que voce lembra sobre X?" quando o fato nao estiver nas instrucoes, ou antes de esquecer.',
      input_schema: {
        type: 'object',
        properties: { busca: { type: 'string', description: 'Parte do texto (opcional).' } },
      },
    },
    async executar(e) {
      const todos = await listarFatos(true);
      const b = textoOuNada(e?.busca)?.toLowerCase();
      const achados = b ? todos.filter((f) => f.fato.toLowerCase().includes(b) || f.categoria === b) : todos;
      return { onde: ondeFicaAMemoria(), total: todos.length, encontrados: achados.length, fatos: achados.slice(0, 40) };
    },
  },
  {
    sistema: 'memoria',
    definicao: {
      name: 'memoria_esquecer',
      description: 'Apaga um fato da memoria de longo prazo, pelo id (de memoria_listar) ou por um trecho do texto que bata com um fato so. Use quando o dono pedir ou quando um fato ficou errado (e guarde o certo com memoria_lembrar).',
      input_schema: {
        type: 'object',
        properties: { fato: { type: 'string', description: 'id do fato ou trecho do texto.' } },
        required: ['fato'],
      },
    },
    async executar(e) {
      return esquecerFato(e?.fato);
    },
  },

  // ---------------------------------------------------------------- agenda
  {
    sistema: 'agenda',
    definicao: {
      name: 'agenda_eventos',
      description: 'Eventos do Google Agenda do dono entre duas datas (padrao: hoje ate daqui 7 dias). Use para "o que tenho hoje/amanha/essa semana?", "estou livre quinta as 15h?" e antes de marcar algo.',
      input_schema: {
        type: 'object',
        properties: {
          de: { type: 'string', description: 'YYYY-MM-DD (padrao hoje).' },
          ate: { type: 'string', description: 'YYYY-MM-DD, inclusive (padrao de + 7 dias, maximo 62 dias).' },
          busca: { type: 'string', description: 'Texto no titulo/descricao (opcional).' },
        },
      },
    },
    async executar(e) {
      const de = dia(e?.de) ?? hojeEmBrasilia();
      let ate = dia(e?.ate) ?? hojeEmBrasilia(7);
      if (ate < de) ate = de;
      const limite = new Date(new Date(`${de}T12:00:00Z`).getTime() + 62 * 86400000).toISOString().slice(0, 10);
      if (ate > limite) ate = limite;
      const eventos = await listarEventos(de, ate, textoOuNada(e?.busca), 100);
      return { de, ate, total: eventos.length, eventos };
    },
  },
  {
    sistema: 'agenda',
    definicao: {
      name: 'agenda_criar_evento',
      description: 'Cria um evento no Google Agenda do dono (compromisso, reuniao, lembrete de tarefa, prazo). Se faltar o dia ou a hora, ' +
        'pergunte antes de criar. Sem fim nem duracao, dura 60 min. Depois de criar, confirme ao dono o titulo, o dia e a hora.',
      input_schema: {
        type: 'object',
        properties: {
          titulo: { type: 'string' },
          inicio: { type: 'string', description: HORARIO },
          fim: { type: 'string', description: `Opcional. ${HORARIO}` },
          duracaoMinutos: { type: 'number', description: 'Opcional, se nao vier o fim.' },
          diaInteiro: { type: 'boolean' },
          descricao: { type: 'string' },
          local: { type: 'string' },
          lembreteMinutos: { type: 'number', description: 'Opcional: aviso do Google X minutos antes.' },
        },
        required: ['titulo', 'inicio'],
      },
    },
    async executar(e) {
      return { criado: await criarEvento(e ?? {}) };
    },
  },
  {
    sistema: 'agenda',
    definicao: {
      name: 'agenda_alterar_evento',
      description: 'Muda titulo, horario, local ou descricao de um evento QUE O GERENTE CRIOU (id de agenda_eventos, campo criadoPeloGerente). ' +
        'Mudando so o inicio, mantem a duracao. Evento marcado pelo dono na mao nao pode ser alterado por aqui.',
      input_schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          titulo: { type: 'string' },
          inicio: { type: 'string', description: HORARIO },
          fim: { type: 'string', description: HORARIO },
          duracaoMinutos: { type: 'number' },
          diaInteiro: { type: 'boolean' },
          descricao: { type: 'string' },
          local: { type: 'string' },
        },
        required: ['id'],
      },
    },
    async executar(e) {
      const { id, ...resto } = e ?? {};
      return { alterado: await alterarEvento(String(id ?? ''), resto) };
    },
  },
  {
    sistema: 'agenda',
    definicao: {
      name: 'agenda_cancelar_evento',
      description: 'Cancela (apaga) um evento QUE O GERENTE CRIOU. Confirme com o dono qual evento antes, dizendo titulo e horario.',
      input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    async executar(e) {
      return cancelarEvento(String(e?.id ?? ''));
    },
  },

  // ---------------------------------------------------------------- notion
  {
    sistema: 'notion',
    definicao: {
      name: 'notion_buscar',
      description: 'Busca paginas no Notion do dono pelo titulo/conteudo (so as compartilhadas com o Gerente). Use para "o que anotei sobre X?", procedimentos, listas, atas.',
      input_schema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] },
    },
    async executar(e) {
      const r = await buscar(String(e?.texto ?? ''), 10);
      return { encontrados: r.length, paginas: r, observacao: r.length ? undefined : 'Nada encontrado. O Notion so mostra as paginas compartilhadas com a integracao do Gerente.' };
    },
  },
  {
    sistema: 'notion',
    definicao: {
      name: 'notion_ler_pagina',
      description: 'Le o texto de uma pagina do Notion (id ou link, de notion_buscar).',
      input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    async executar(e) {
      return lerPagina(String(e?.id ?? ''));
    },
  },
  {
    sistema: 'notion',
    definicao: {
      name: 'notion_criar_nota',
      description: 'Cria uma nota (subpagina) na pagina do Gerente no Notion: anotacao de reuniao, lista de tarefas, ideia, resumo que o dono pediu para salvar. ' +
        'Linhas comecando com "- " viram lista. Para fato curto que o Gerente deve lembrar sempre, use memoria_lembrar.',
      input_schema: {
        type: 'object',
        properties: { titulo: { type: 'string' }, conteudo: { type: 'string' } },
        required: ['titulo', 'conteudo'],
      },
    },
    async executar(e) {
      return { criada: await criarNota(String(e?.titulo ?? ''), String(e?.conteudo ?? '')) };
    },
  },
  {
    sistema: 'notion',
    definicao: {
      name: 'notion_acrescentar',
      description: 'Acrescenta texto ao FIM de uma pagina do Notion (id ou link). Nao apaga nem muda o que ja existe.',
      input_schema: {
        type: 'object',
        properties: { id: { type: 'string' }, conteudo: { type: 'string' } },
        required: ['id', 'conteudo'],
      },
    },
    async executar(e) {
      return { acrescentado: await acrescentar(String(e?.id ?? ''), String(e?.conteudo ?? '')) };
    },
  },

  // ---------------------------------------------------------------- instagram (v1.13.0)
  {
    sistema: 'instagram',
    definicao: {
      name: 'instagram_preparar_post',
      description: 'Prepara um post no Instagram da loja com as fotos/videos que o dono mandou neste chat (ultimas 24 h; album vira carrossel, ' +
        'video sozinho vira reels) e MANDA A PREVIA com os botoes Publicar/Agendar e Cancelar. NAO publica: so o dono, no botao. ' +
        'Use quando ele pedir para postar/agendar no Instagram. A legenda e exatamente a que ele mandou; se ele pedir para voce criar, ' +
        'escreva uma legenda curta de loja (beneficio do produto, chamada para comprar, ate 5 hashtags) e use. Para mudar a legenda ou o ' +
        'horario depois da previa, chame de novo (a previa velha e cancelada). Sem horario = publica quando ele tocar no botao.',
      input_schema: {
        type: 'object',
        properties: {
          legenda: { type: 'string', description: 'Texto do post (ate 2200 caracteres, ate 30 hashtags). Story nao tem legenda.' },
          quando: { type: 'string', description: 'Opcional, para agendar: "YYYY-MM-DDTHH:MM", horario de Brasilia.' },
          formato: { type: 'string', enum: ['feed', 'story'], description: 'Padrao feed. Story so se ele pedir.' },
          quantas: { type: 'number', description: 'Opcional: usar so as N ultimas fotos/videos recebidos (padrao: todas as pendentes).' },
        },
      },
    },
    async executar(e, ctx) {
      if (!ctx?.conversa) return { erro: 'Post no Instagram so pelo Telegram do dono (e onde chegam as fotos e os botoes).' };
      return prepararPost(ctx.conversa, e ?? {});
    },
  },
  {
    sistema: 'instagram',
    definicao: {
      name: 'instagram_posts',
      description: 'Posts do Instagram agendados (com id e horario) e os ultimos publicados (com link) ou que deram erro.',
      input_schema: { type: 'object', properties: {} },
    },
    async executar() {
      return listarPosts();
    },
  },
  {
    sistema: 'instagram',
    definicao: {
      name: 'instagram_cancelar_agendado',
      description: 'Cancela um post agendado que ainda nao saiu (id de instagram_posts). Post ja publicado nao se apaga por aqui: o dono apaga no app do Instagram.',
      input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    async executar(e, ctx) {
      return cancelarAgendado(ctx?.conversa, String(e?.id ?? ''));
    },
  },
  {
    sistema: 'instagram',
    definicao: {
      name: 'instagram_conta',
      description: 'Qual conta do Instagram esta ligada, quantos posts por API ja foram feitos nas ultimas 24 h (limite da Meta: 100) e ate quando vale o token.',
      input_schema: { type: 'object', properties: {} },
    },
    async executar() {
      return estadoDaConta();
    },
  },
  // ---------------------------------------------------------------- internet (v1.14.0)
  {
    sistema: 'internet',
    definicao: {
      name: 'internet_buscar',
      description: 'Pesquisa na INTERNET em geral (busca oficial, resultados do Brasil): qualquer assunto que nao esta nos sistemas da MCS ' +
        'nem nas fontes de produto: fornecedor, fabricante, norma do Inmetro, regra nova do Mercado Livre/Shopee/TikTok, imposto, ' +
        'frete, noticia, concorrente, preco em outras lojas, como fazer algo. Devolve titulo, link e trecho de cada resultado. ' +
        'Cada busca gasta 1 credito do plano gratis (1.000 por mes): faca 1 busca bem escrita, no maximo 2 por pergunta. ' +
        'Para PRODUTO (vende? quanto custa? Shopee? YouTube?) prefira pesquisar_produto. Sempre diga de qual site veio a informacao.',
      input_schema: {
        type: 'object',
        properties: {
          termo: { type: 'string', description: 'O que buscar, como se digitasse no Google (portugues).' },
          tipo: { type: 'string', enum: ['geral', 'noticias'], description: 'noticias = so noticias recentes. Padrao geral.' },
          dias: { type: 'integer', description: 'Opcional: so dos ultimos N dias (1, 7, 30 ou 365).' },
          sites: { type: 'array', items: { type: 'string' }, description: 'Opcional: so nestes sites, ex.: ["gov.br", "mercadolivre.com.br"].' },
          quantos: { type: 'integer', description: 'Resultados, 1 a 10. Padrao 5.' },
        },
        required: ['termo'],
      },
    },
    async executar(e) {
      const termo = textoOuNada(e?.termo);
      if (!termo) return { erro: 'Diga o que buscar.' };
      try {
        const r = await buscarNaInternet({ termo, tipo: e?.tipo === 'noticias' ? 'noticias' : 'geral', dias: Number(e?.dias) || undefined, sites: Array.isArray(e?.sites) ? e.sites : undefined, quantos: Number(e?.quantos) || 5 });
        return { ...r, observacao: r.resultados.length ? 'Resultados da web: confira no link antes de decidir. Cite o site.' : 'Nada encontrado; tente outras palavras.' };
      } catch (err: any) {
        return { erro: `Busca na internet: ${err?.message || String(err)}` };
      }
    },
  },
  {
    sistema: 'internet',
    definicao: {
      name: 'internet_ler_pagina',
      description: 'Le o TEXTO de ate 3 paginas da internet (link de um resultado do internet_buscar ou um link que o dono mandou), para ' +
        'responder com o conteudo da pagina e nao so o trecho. Gasta 1 credito. Nao abre pagina que pede login.',
      input_schema: {
        type: 'object',
        properties: { links: { type: 'array', items: { type: 'string' }, description: 'Ate 3 links completos (https://...).' } },
        required: ['links'],
      },
    },
    async executar(e) {
      const links = Array.isArray(e?.links) ? e.links : typeof e?.links === 'string' ? [e.links] : [];
      try {
        return await lerPaginasDaInternet(links);
      } catch (err: any) {
        return { erro: `Ler pagina: ${err?.message || String(err)}` };
      }
    },
  },
];

/** As ferramentas que valem agora: memoria sempre; agenda e Notion so quando configurados. */
export function ferramentasPessoaisAtivas(): { ativas: FerramentaPessoal[]; avisos: string[] } {
  const avisos: string[] = [];
  const agenda = agendaConfigurada();
  const notion = notionConfigurado();
  if (!agenda) avisos.push('O Google Agenda nao esta ligado ao Gerente (faltam GOOGLE_SERVICE_ACCOUNT_JSON e GOOGLE_AGENDA_ID). Se pedirem agenda, diga que falta configurar.');
  if (!notion) avisos.push('O Notion nao esta ligado ao Gerente (faltam NOTION_TOKEN e NOTION_PAGINA). Se pedirem nota no Notion, diga que falta configurar; a memoria de longo prazo fica no arquivo do Gerente.');
  const instagram = instagramConfigurado();
  if (!instagram) avisos.push('O Instagram nao esta ligado ao Gerente (falta INSTAGRAM_TOKEN). Se pedirem para postar, diga que falta configurar.');
  const internet = internetConfigurada();
  if (!internet) avisos.push('A busca na internet nao esta ligada ao Gerente (falta TAVILY_API_KEY). Se pedirem para pesquisar na web, diga que falta configurar; para produto use pesquisar_produto.');
  const ativas = FERRAMENTAS_PESSOAIS.filter((f) => (f.sistema === 'agenda' ? agenda : f.sistema === 'notion' ? notion : f.sistema === 'instagram' ? instagram : f.sistema === 'internet' ? internet : true));
  return { ativas, avisos };
}
