import { describe, expect, it } from 'vitest';
import { METODOS, metodoPorId } from '@/lib/metodos/catalogo';
import { proporcaoWilson } from '@/lib/metodos/proporcao-wilson';
import { taxaPor100mil } from '@/lib/metodos/taxa-por-100mil';
import { deflacionar } from '@/lib/metodos/deflacao';
import { juroReal } from '@/lib/metodos/juro-real';
import { corrigir } from '@/lib/metodos/correcao';
import { regressaoHedonicaLogLinear } from '@/lib/math/regression';

/** IPCA mensal de 2024 como publicado pelo IBGE (SGS 433); acumulado do ano: 4,83%. */
const IPCA_2024 = [0.42, 0.83, 0.16, 0.38, 0.46, 0.21, 0.38, -0.02, 0.44, 0.56, 0.39, 0.52].map((value, i) => ({ date: `2024-${String(i + 1).padStart(2, '0')}-01`, value }));

describe('catálogo de métodos', () => {
  it('19 métodos numerados (sem o #2) mais os acréscimos, todos com referência completa, tipo e incerteza', () => {
    expect(METODOS.filter(m => m.numero !== undefined)).toHaveLength(19);
    expect(METODOS.some(m => m.numero === 2)).toBe(false);
    expect(new Set(METODOS.map(m => m.id)).size).toBe(METODOS.length);
    for (const m of METODOS) {
      expect(m.referencia.url, m.id).toMatch(/^https?:\/\/\S+$/);
      expect(m.referencia.autor, m.id).not.toBe('');
      expect(m.referencia.ano, m.id).toBeGreaterThan(1800);
      expect(m.referencia.publicacao, m.id).not.toBe('');
      expect(['observado', 'derivado', 'projecao']).toContain(m.tipo);
      expect(['nenhuma', 'wilson', 'poisson', 'intervalo-modelo']).toContain(m.incerteza);
      expect(m.formula, m.id).not.toBe('');
      expect(m.implementado, m.id).toBe(typeof m.executar === 'function');
    }
  });
  it('23 métodos implementados, todos com executar ligado (os 5 originais, #5, #6, #11, #13, #14, #15, #18, #20, preço hedônico e os 9 acréscimos de lib/math)', () => {
    expect(METODOS.filter(m => m.implementado).map(m => m.id).sort()).toEqual([
      'acessibilidade-moradia', 'aderencia-loterias', 'concentracao-hhi-gini', 'correcao-monetaria', 'correlacao-pearson', 'correlacao-spearman',
      'decomposicao-sazonal-classica', 'deflacao', 'dengue-incidencia', 'dispersao-interquartil', 'dispersao-preco-combustivel', 'inflacao-pessoal',
      'juro-real', 'media-geometrica-jevons', 'mediana-estratificada', 'outliers-mad', 'poder-compra-salario-minimo', 'preco-hedonico',
      'proporcao-wilson', 'regressao-mqo', 'suavizacao-holt', 'taxa-por-100mil', 'volatilidade-eleitoral',
    ]);
    expect(METODOS.filter(m => m.implementado)).toHaveLength(23);
    expect(METODOS.filter(m => m.numero !== undefined && !m.implementado).map(m => m.numero)).toEqual([3, 4, 7, 8, 9, 10, 19]); // os 7 do motor batch Colab (Fase 3)
    for (const m of METODOS.filter(x => x.implementado)) expect(typeof m.executar, m.id).toBe('function');
  });
  it('preço hedônico está ligado a regressaoHedonicaLogLinear, com Rosen (1974), JPE 82(1) e rótulo derivado', () => {
    const h = metodoPorId('preco-hedonico');
    expect(h).toMatchObject({ tipo: 'derivado', incerteza: 'intervalo-modelo', implementado: true });
    expect(h?.executar).toBe(regressaoHedonicaLogLinear);
    expect(h?.referencia).toMatchObject({ autor: 'Rosen, S.', ano: 1974, doi: '10.1086/260169' });
    expect(h?.referencia.publicacao).toContain('Journal of Political Economy 82(1)');
    const r = h!.executar as unknown as typeof regressaoHedonicaLogLinear;
    const d = r([100, 130, 160, 200, 260, 330], [[1], [2], [3], [4], [5], [6]]);
    expect(d.ok && d.dados.coeficientes[1].efeitoPercentualExatoPct).toBeGreaterThan(0);
  });
  it('as funções ligadas executam o exemplo da referência', () => {
    const ex = (id: string) => metodoPorId(id)!.executar as unknown as (...a: unknown[]) => { ok: boolean; dados?: Record<string, unknown> };
    expect(ex('poder-compra-salario-minimo')(1000, 500, 100, 125).dados).toMatchObject({ salarioReal: 800 });
    expect(ex('inflacao-pessoal')([{ gastoInicial: 100, variacaoPct: 10 }, { gastoInicial: 300, variacaoPct: 2 }]).dados).toMatchObject({ inflacaoPct: 4 });
    expect(ex('volatilidade-eleitoral')([40, 35, 25], [30, 40, 30]).dados).toMatchObject({ volatilidade: 10 });
    expect(ex('concentracao-hhi-gini')([50, 50]).dados).toMatchObject({ hhiCade: 5000 });
    expect(ex('aderencia-loterias')([10, 10, 10, 10]).dados).toMatchObject({ chiQuadrado: 0, pValor: 1 });
    expect(ex('acessibilidade-moradia')(500_000, 100_000).dados).toMatchObject({ razao: 5 });
    expect(ex('dengue-incidencia')(250, 400_000).dados).toMatchObject({ taxa: 62.5 });
    expect(ex('dispersao-preco-combustivel')([5.5, 5.6, 5.7, 5.8, 6.1]).ok).toBe(true);
    expect(ex('mediana-estratificada')([1, 2, 3, 4, 5].map(v => ({ v, s: 'A' })), { A: 1 }).dados).toMatchObject({ mediana: 3, n: 5 });
    expect(ex('media-geometrica-jevons')([1, 4, 16]).dados).toMatchObject({ mediaGeometrica: 4 });
    expect(ex('outliers-mad')([10, 11, 12, 10, 11, 12, 11, 100]).dados).toMatchObject({ removidos: [100] });
    expect(ex('correlacao-pearson')([1, 2, 3, 4, 5], [2, 4, 6, 8, 11]).ok).toBe(true);
    expect(ex('correlacao-spearman')([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]).dados).toMatchObject({ rho: -1 });
    expect(ex('regressao-mqo')([3, 5, 7.1, 9, 11], [[1], [2], [3], [4], [5]]).ok).toBe(true);
    expect(ex('decomposicao-sazonal-classica')(Array.from({ length: 8 }, (_, i) => i + (i % 2)), 2).ok).toBe(true);
    expect(ex('suavizacao-holt')([1, 2, 3.5, 4, 5.5, 6, 7.5]).ok).toBe(true);
  });
  it('tipo da suavização de Holt é projeção; demais derivados/observados', () => {
    expect(metodoPorId('suavizacao-holt')?.tipo).toBe('projecao');
    expect(metodoPorId('regressao-mqo')?.incerteza).toBe('intervalo-modelo');
  });
});

describe('proporção de Wilson (#12)', () => {
  // Newcombe (1998), Statistics in Medicine 17:857, tabela I: IC de Wilson a 95 %.
  it.each([[81, 263, 0.2553, 0.3662], [15, 148, 0.0624, 0.1605], [0, 20, 0, 0.1611], [20, 20, 0.8389, 1]])('%i/%i → [%f; %f]', (x, n, lo, hi) => {
    const w = proporcaoWilson(x, n)!;
    expect(w.inferior).toBeCloseTo(lo, 4);
    expect(w.superior).toBeCloseTo(hi, 4);
  });
  it('recusa entrada inválida', () => {
    expect(proporcaoWilson(5, 0)).toBeNull();
    expect(proporcaoWilson(6, 5)).toBeNull();
    expect(proporcaoWilson(1.5, 5)).toBeNull();
    expect(proporcaoWilson(1, 5, 0.5)).toBeNull();
  });
});

describe('taxa por 100 mil com IC de Poisson (#1)', () => {
  it('taxa = ocorrências ÷ população × 100.000', () => {
    expect(taxaPor100mil(250, 400_000)!.taxa).toBeCloseTo(62.5, 10);
  });
  it('Byar acompanha o intervalo exato de Garwood: 10 ocorrências → [4,795; 18,39] (tolerância 0,05)', () => {
    const t = taxaPor100mil(10, 100_000)!;
    expect(Math.abs(t.ic.inferior - 4.795)).toBeLessThan(0.05);
    expect(Math.abs(t.ic.superior - 18.39)).toBeLessThan(0.05);
  });
  it('contagem zero tem limite inferior 0 e superior ≈ 3,69 (exato: 3,689)', () => {
    const t = taxaPor100mil(0, 100_000)!;
    expect(t.ic.inferior).toBe(0);
    expect(Math.abs(t.ic.superior - 3.689)).toBeLessThan(0.1);
  });
  it('recusa população não positiva e contagem fracionária', () => {
    expect(taxaPor100mil(1, 0)).toBeNull();
    expect(taxaPor100mil(1.5, 10)).toBeNull();
    expect(taxaPor100mil(-1, 10)).toBeNull();
  });
});

describe('deflação (#17), juro real e correção (#16)', () => {
  it('R$ 1.048,31 de dez/2024 valem R$ 1.000 em reais de dez/2023 (IPCA 2024 = 4,83 %)', () => {
    const r = deflacionar(1048.31, IPCA_2024, '2024-12', '2023-12');
    expect(r.ok && Math.abs(r.real - 1000)).toBeLessThan(0.01);
    expect(r.ok && r.fator).toBeCloseTo(1 / 1.04831296, 8);
  });
  it('é o inverso da correção: levar para a base e voltar devolve o valor', () => {
    const ida = deflacionar(1000, IPCA_2024, '2024-03', '2024-11');
    expect(ida.ok).toBe(true);
    if (!ida.ok) return;
    const volta = deflacionar(ida.real, IPCA_2024, '2024-11', '2024-03');
    expect(volta.ok && volta.real).toBeCloseTo(1000, 8);
    // abr–nov/2024 pelo IPCA = corrigir de 2024-04 a 2024-11
    const c = corrigir({ indice: 'ipca', valor: 1000, de: '2024-04', ate: '2024-11' }, IPCA_2024);
    expect(c.ok && ida.real).toBeCloseTo(c.ok ? c.corrigido : 0, 8);
  });
  it('mês sem taxa é erro, nunca interpolado', () => {
    const r = deflacionar(100, IPCA_2024, '2025-02', '2024-12');
    expect(r.ok).toBe(false);
  });
  it('juro real de Fisher: 10 % nominal com 5 % de inflação = 4,7619 %, não 5 %', () => {
    expect(juroReal(10, 5)!).toBeCloseTo(4.761905, 6);
    expect(juroReal(10, -100)).toBeNull();
  });
  it('correção: R$ 1.000 de jan a dez/2024 pelo IPCA = R$ 1.048,31 (Calculadora do Cidadão; IBGE 4,83 %)', () => {
    const r = corrigir({ indice: 'ipca', valor: 1000, de: '2024-01', ate: '2024-12' }, IPCA_2024);
    expect(r.ok && Math.abs(r.corrigido - 1048.31)).toBeLessThanOrEqual(0.01);
  });
});
