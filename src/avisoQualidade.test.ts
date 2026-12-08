import { describe, expect, it } from 'vitest';
import { casosNovos, textoDoAviso } from './avisoQualidade';
import { requisicaoPermitida } from './sistemas';

const agora = new Date('2026-12-08T12:00:00Z');
const caso = (p: string, em: string, chave = 'defeito_funcionamento') => ({ protocolo: p, conferenciaChave: chave, conferidaEm: em });

describe('aviso de qualidade', () => {
  it('avisa so defeito de funcionamento ainda nao avisado', () => {
    const casos = [caso('A', '2026-12-08 11:00:00'), caso('B', '2026-12-01 10:00:00'), caso('C', '2026-12-08 11:30:00', 'danificado')];
    expect(casosNovos(casos, new Set(['A']), agora).map((c) => c.protocolo)).toEqual(['B']);
  });

  it('na primeira rodada (sem arquivo) avisa so o que foi conferido nas ultimas 6 horas', () => {
    const casos = [caso('A', '2026-12-08 07:00:00'), caso('B', '2026-12-08 05:00:00')];
    expect(casosNovos(casos, null, agora).map((c) => c.protocolo)).toEqual(['A']);
  });

  it('texto tem produto, lote, risco e o link do caso', () => {
    const t = textoDoAviso({ protocolo: 'MCS-1', produto: 'Lanterna', sku: 'LAN-1', lote: 'L12', risco: 'Sim', motivoReal: 'Nao liga' }, 'https://atendimento.mcs.ind.br');
    expect(t).toContain('fabricante');
    expect(t).toContain('Lanterna (SKU LAN-1)');
    expect(t).toContain('Modelo / lote: L12');
    expect(t).toContain('Risco a seguranca: Sim');
    expect(t).toContain('https://atendimento.mcs.ind.br/painel#MCS-1');
  });

  it('a trava de leitura libera a rota de casos de qualidade da Central', () => {
    expect(requisicaoPermitida('ocorrencias', 'GET', '/api/admin/qualidade/casos?dias=14')).toBe(true);
    expect(requisicaoPermitida('ocorrencias', 'GET', '/api/admin/qualidade.csv')).toBe(false);
  });
});
