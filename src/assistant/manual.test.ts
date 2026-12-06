import { describe, expect, it } from 'vitest';
import { carregarManual, executarManual, lerSecoes, manualParaInstrucoes, normalizarTela, secoesDaTela } from './manual';
import { FERRAMENTAS_DO_ATENDIMENTO, ferramentasDoPainel, regrasDoPainel } from './conversa';

describe('manual dos sistemas', () => {
  it('le as secoes pelo marcador ## [id]', () => {
    const s = lerSecoes('# titulo\n\n## [a] Sistema A\nlinha 1\n\n## [a#x] Aba X\nlinha 2\n', 'a.md');
    expect(s.map((x) => x.id)).toEqual(['a', 'a#x']);
    expect(s[1].texto).toBe('linha 2');
  });

  it('o manual do repositorio cobre todas as telas do menu lateral', () => {
    const ids = carregarManual(true).map((s) => s.id);
    for (const t of ['geral', 'glossario', 'analytics', 'analytics#operacao', 'analytics#promocoes', 'analytics#custos', 'analytics#compras',
      'analytics#radar', 'analytics#videos', 'analytics#reposicao', 'analytics#hoje', 'analytics#desempenho', 'analytics#acompanhamento',
      'ocorrencias', 'ocorrencias#devolucoes', 'ocorrencias#ocorrencias', 'ocorrencias#equipe', 'ocorrencias#numeros',
      'bot', 'actions', 'pedidos', 'etiquetas', 'dashboard', 'backup']) {
      expect(ids, t).toContain(t);
    }
  });

  it('acha a secao da tela e a geral do sistema; aba sem secao cai na geral', () => {
    expect(secoesDaTela('analytics#operacao').map((s) => s.id)).toEqual(['analytics', 'analytics#operacao']);
    expect(secoesDaTela('bot#pendentes').map((s) => s.id)).toEqual(['bot']);
    expect(secoesDaTela('<script>')).toEqual([]);
  });

  it('normaliza a tela que vem do navegador', () => {
    expect(normalizarTela('Analytics#Operacao')).toBe('analytics#operacao');
    expect(normalizarTela('a#b#c')).toBe('');
    expect(normalizarTela(undefined)).toBe('');
  });

  it('instrucoes trazem o indice e so a secao da tela aberta', () => {
    const t = manualParaInstrucoes('ocorrencias#devolucoes', 'Central › Devoluções');
    expect(t).toContain('TELA ABERTA AGORA: Central › Devoluções');
    expect(t).toContain('Bipar pacote');
    expect(t).not.toContain('Radar de produtos\nIdeias'); // secao de outra tela fica fora
    expect(t).toContain('- analytics#radar:');
  });

  it('manual_ler por id e por palavra', () => {
    expect((executarManual({ secao: 'etiquetas' }) as any).id).toBe('etiquetas');
    const r = executarManual({ secao: 'bipar pacote' }) as any;
    expect(r.encontradas[0].id).toBe('ocorrencias#devolucoes');
    expect((executarManual({ secao: 'xyzxyz' }) as any).erro).toBeTruthy();
  });
});

describe('chat dos paineis: ferramentas por perfil', () => {
  const todas = ['panorama_da_operacao', 'nf_vendas_do_dia', 'ocorrencias_lista', 'nf_buscar_pedido', 'promocoes_do_ml', 'agenda_eventos', 'memoria_lembrar', 'notion_buscar']
    .map((name) => ({ name, description: '', input_schema: {} }));

  it('gerente ve tudo menos agenda, Notion e memoria; ganha o manual', () => {
    const n = ferramentasDoPainel(todas, 'gerente').map((f) => f.name);
    expect(n).toContain('panorama_da_operacao');
    expect(n).toContain('manual_ler');
    expect(n.some((x) => /^(agenda_|notion_|memoria_)/.test(x))).toBe(false);
  });

  it('atendimento fica sem venda, margem e promocoes', () => {
    const n = ferramentasDoPainel(todas, 'atendimento').map((f) => f.name);
    expect(n.sort()).toEqual(['manual_ler', 'nf_buscar_pedido', 'ocorrencias_lista']);
    expect(FERRAMENTAS_DO_ATENDIMENTO.has('nf_vendas_do_dia')).toBe(false);
  });

  it('regras do atendimento proibem valores', () => {
    expect(regrasDoPainel({ tela: 'x', perfil: 'atendimento', nome: 'Bia' })).toContain('PERFIL ATENDIMENTO');
    expect(regrasDoPainel({ tela: 'x', perfil: 'gerente', nome: 'Joao' })).not.toContain('PERFIL ATENDIMENTO');
  });
});
