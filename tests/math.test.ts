import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  lnGamma, betaIncompletaRegularizada, gamaIncompletaRegularizadaP, gamaIncompletaRegularizadaQ, normalPadraoCdf, normalPadraoQuantil,
  tStudentCdf, tStudentPValorBicaudal, tStudentQuantil, fSnedecorPValorSuperior, quiQuadradoPValorSuperior,
} from '@/lib/math/distributions';
import { medianaEstratificada, medianaEstratificadaOficial, pesosDoBase, quantisEstratificados, PESO_MIN_ESTRATO } from '@/lib/math/stratified-quantiles';
import { quantilLinear, dispersaoInterquartil, mediaGeometricaJevons, indiceElementarJevons, filtrarOutliersMad, concentracaoHhiGini } from '@/lib/math/dispersion';
import { correlacaoPearson, correlacaoSpearman } from '@/lib/math/correlation';
import { regressaoMultiplaMqo, regressaoLinearSimples, regressaoHedonicaLogLinear } from '@/lib/math/regression';
import { mediaMovelCentrada, decomposicaoSazonalClassica, autocorrelacaoAcf, suavizacaoHoltLinear, taxaCrescimentoComposta } from '@/lib/math/timeseries';
import { poderCompraSalarioMinimo, inflacaoPessoalLaspeyres, volatilidadeEleitoralPedersen, aderenciaUniformeQuiQuadrado, acessibilidadeMoradia, incidenciaDenguePor100mil } from '@/lib/math/applied-catalog';
import { CONTRATOS_BATCH_COLAB } from '@/lib/math/catalog-contracts';
import * as motor from '@/lib/math';

const ok = <T,>(r: { ok: boolean } & Record<string, unknown>): T => { expect(r.ok, JSON.stringify(r)).toBe(true); return (r as unknown as { dados: T }).dados; };

describe('distribuições exatas (valores de R/NIST, tolerância < 1e-6)', () => {
  it('lnGamma: Γ(½) = √π, Γ(10) = 9!, reflexão em z < ½', () => {
    expect(lnGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12);
    expect(lnGamma(10)).toBeCloseTo(Math.log(362880), 12);
    expect(lnGamma(0.1)).toBeCloseTo(2.252712651734206, 12);
    expect(lnGamma(Number.NaN)).toBeNaN();
  });
  it('normal padrão: Φ(1,96), caudas e quantil (pnorm/qnorm do R)', () => {
    expect(normalPadraoCdf(1.96)).toBeCloseTo(0.9750021048517795, 10);
    expect(normalPadraoCdf(0)).toBe(0.5);
    expect(normalPadraoCdf(-10) / 7.619853024160527e-24).toBeCloseTo(1, 8);
    expect(normalPadraoQuantil(0.975)).toBeCloseTo(1.959963984540054, 11);
    expect(normalPadraoQuantil(0.5)).toBeCloseTo(0, 12);
    for (const p of [1e-10, 1e-4, 0.01, 0.3, 0.9, 0.999]) expect(normalPadraoCdf(normalPadraoQuantil(p)) / p).toBeCloseTo(1, 10);
    expect(normalPadraoQuantil(0)).toBe(-Infinity);
    expect(normalPadraoQuantil(1.2)).toBeNaN();
  });
  it('gama e beta incompletas: casos de forma fechada', () => {
    expect(gamaIncompletaRegularizadaP(1, 2)).toBeCloseTo(1 - Math.exp(-2), 12);
    expect(gamaIncompletaRegularizadaP(3, 1) + gamaIncompletaRegularizadaQ(3, 1)).toBeCloseTo(1, 12);
    expect(gamaIncompletaRegularizadaQ(2, 20)).toBeCloseTo(21 * Math.exp(-20), 14);
    expect(betaIncompletaRegularizada(0.3, 1, 1)).toBeCloseTo(0.3, 13);
    expect(betaIncompletaRegularizada(0.5, 2, 2)).toBeCloseTo(0.5, 13);
    expect(betaIncompletaRegularizada(0.2, 2, 3)).toBeCloseTo(0.1808, 12); // I = 6x²−8x³+3x⁴
    expect(betaIncompletaRegularizada(1.5, 1, 1)).toBeNaN();
  });
  it('t de Student: quantis tabulados para gl = 1, 5, 30 (qt do R) e fecho analítico', () => {
    expect(tStudentQuantil(0.975, 1)).toBeCloseTo(12.706204736174694, 8);
    expect(tStudentQuantil(0.975, 5)).toBeCloseTo(2.570581835636314, 9);
    expect(tStudentQuantil(0.975, 30)).toBeCloseTo(2.042272456301238, 9);
    expect(tStudentQuantil(0.025, 5)).toBeCloseTo(-2.570581835636314, 9);
    expect(tStudentQuantil(0.5, 7)).toBe(0);
    for (const gl of [1, 1.5, 2, 5, 30, 400]) for (const p of [1e-6, 0.01, 0.2, 0.7, 0.999]) expect(Math.abs(tStudentCdf(tStudentQuantil(p, gl), gl) - p) / Math.min(p, 1 - p)).toBeLessThan(1e-9);
    // gl = 1 (Cauchy): F(t) = ½ + atan(t)/π ; gl = 2: F(t) = ½ + t/(2√(2+t²))
    expect(tStudentCdf(1.7, 1)).toBeCloseTo(0.5 + Math.atan(1.7) / Math.PI, 12);
    expect(tStudentCdf(-0.8, 2)).toBeCloseTo(0.5 - 0.8 / (2 * Math.sqrt(2 + 0.64)), 12);
    expect(tStudentPValorBicaudal(2.570581835636314, 5)).toBeCloseTo(0.05, 10);
    expect(tStudentPValorBicaudal(0, 5)).toBe(1);
    expect(tStudentQuantil(0.9, 0.5)).toBeNaN();
  });
  it('F de Snedecor: valor crítico tabulado e fecho analítico para gl1 = 2', () => {
    expect(fSnedecorPValorSuperior(3.708264819, 3, 10)).toBeCloseTo(0.05, 6); // qf(0,95; 3; 10)
    expect(fSnedecorPValorSuperior(4.964602744, 1, 10)).toBeCloseTo(0.05, 6); // qf(0,95; 1; 10)
    expect(fSnedecorPValorSuperior(2.5, 2, 8)).toBeCloseTo((1 + (2 * 2.5) / 8) ** -4, 12);
    expect(fSnedecorPValorSuperior(0, 2, 8)).toBe(1);
  });
  it('qui-quadrado: valores críticos tabulados e fecho analítico', () => {
    expect(quiQuadradoPValorSuperior(11.0704976935, 5)).toBeCloseTo(0.05, 8); // qchisq(0,95; 5)
    expect(quiQuadradoPValorSuperior(3.841458821, 1)).toBeCloseTo(0.05, 8);
    expect(quiQuadradoPValorSuperior(4.6, 2)).toBeCloseTo(Math.exp(-2.3), 12);
    expect(quiQuadradoPValorSuperior(-1, 3)).toBe(1);
  });
});

describe('mediana estratificada (Prasad & Richards 2008)', () => {
  const base = [...Array(6).fill({ v: 300, s: 'A' }), ...Array(6).fill({ v: 900, s: 'B' })] as { v: number; s: string }[];
  const pesos = { A: 0.5, B: 0.5 };
  it('é quase invariante a choque de composição: vender mais imóvel caro quase não move a mediana estratificada', () => {
    const rep = (vs: number[], k: number, s: string) => Array.from({ length: k }, () => vs.map(v => ({ v, s }))).flat();
    const A = Array.from({ length: 21 }, (_, i) => 100 + 10 * i), B = Array.from({ length: 21 }, (_, i) => 200 + 10 * i); // distribuições sobrepostas
    const normal = [...rep(A, 20, 'A'), ...rep(B, 20, 'B')];
    const choque = [...rep(A, 5, 'A'), ...rep(B, 35, 'B')];
    const simples = (o: { v: number }[]) => quantilLinear(o.map(x => x.v), 0.5)!;
    expect(simples(choque) - simples(normal)).toBeGreaterThan(25); // a mediana simples dispara só pela composição
    expect(Math.abs(medianaEstratificada(choque, pesos)! - medianaEstratificada(normal, pesos)!)).toBeLessThan(10);
    expect(medianaEstratificada(normal, pesos)!).toBeCloseTo(250, 0); // F_A(m) + F_B(m) = 1 ⇒ m = 250
  });
  it('com pesos proporcionais ao tamanho dos estratos equivale à mediana simples (pontos de posição central)', () => {
    const obs = [5, 1, 9, 3, 7, 11, 2, 8].map((v, i) => ({ v, s: i % 2 ? 'A' : 'B' }));
    expect(medianaEstratificada(obs, pesosDoBase(obs.map(o => o.s)))).toBeCloseTo(quantilLinear(obs.map(o => o.v), 0.5)!, 10);
    const q = quantisEstratificados(obs, pesosDoBase(obs.map(o => o.s)), [0.25, 0.75])!;
    expect(q[0]).toBeLessThan(q[1]);
  });
  it('estrato ausente renormaliza; estrato novo recebe o piso; validações rejeitam entrada ruim', () => {
    expect(medianaEstratificada([{ v: 10, s: 'A' }, { v: 20, s: 'A' }, { v: 30, s: 'A' }], { A: 0.3, B: 0.7 })).toBe(20);
    expect(PESO_MIN_ESTRATO).toBe(0.0005);
    expect(medianaEstratificada([{ v: Number.NaN, s: 'A' }], pesos)).toBeNull();
    expect(medianaEstratificada([{ v: Infinity, s: 'A' }], pesos)).toBeNull();
    expect(medianaEstratificada([{ v: 1, s: 'A' }], { A: -1 })).toBeNull();
    expect(quantisEstratificados([{ v: 1, s: 'A' }], pesos, [1.5])).toBeNull();
    expect(quantisEstratificados([{ v: 1, s: 'A' }], pesos, [0.5], { nMinimo: 2 })).toBeNull();
    expect(medianaEstratificada([], pesos)).toBeNull();
  });
  it('versão oficial: mediana, quartis, n, estratos e códigos de erro', () => {
    const d = ok<{ mediana: number; q1: number; q3: number; n: number; estratosPresentes: number }>(medianaEstratificadaOficial(base, pesos));
    expect(d).toMatchObject({ n: 12, estratosPresentes: 2 });
    expect(d.mediana).toBeCloseTo(600, 9);
    expect(d.q1).toBeLessThan(d.q3);
    const curta = medianaEstratificadaOficial(base.slice(0, 3), pesos);
    expect(curta.ok === false && curta.codigo).toBe('amostra-insuficiente');
    const ruim = medianaEstratificadaOficial([...base, { v: NaN, s: 'A' }], pesos);
    expect(ruim.ok === false && ruim.codigo).toBe('entrada-invalida');
    const r = medianaEstratificadaOficial([...base, { v: 1, s: 'C' }], pesos);
    expect(r.ok && r.avisos.length).toBe(1);
    expect(pesosDoBase(['A', 'A', 'B'])).toEqual({ A: 0.666667, B: 0.333333 });
  });
});

describe('dispersão, Jevons, outliers MAD e concentração', () => {
  it('quantil Tipo 7 de Hyndman & Fan (quantile(1:10, p) do R)', () => {
    const v = [10, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(quantilLinear(v, 0.25)).toBeCloseTo(3.25, 12);
    expect(quantilLinear(v, 0.5)).toBeCloseTo(5.5, 12);
    expect(quantilLinear(v, 0.75)).toBeCloseTo(7.75, 12);
    expect(quantilLinear(v, 0)).toBe(1);
    expect(quantilLinear(v, 1)).toBe(10);
    expect(v[0]).toBe(10); // não muta
    expect(quantilLinear([], 0.5)).toBeNull();
    expect(quantilLinear([1, NaN], 0.5)).toBeNull();
    expect(quantilLinear([1, 2], 1.1)).toBeNull();
  });
  it('dispersão interquartil: IQR, CV e spread (preços de combustível)', () => {
    const d = ok<{ n: number; iqr: number; mediana: number; coeficienteVariacao: number; spreadRelativo: number; desvioPadraoAmostral: number; media: number; dispersaoRelativaMediana: number }>(dispersaoInterquartil([5.5, 5.6, 5.7, 5.8, 6.1]));
    expect(d.iqr).toBeCloseTo(0.2, 12);
    expect(d.mediana).toBeCloseTo(5.7, 12);
    expect(d.media).toBeCloseTo(5.74, 12);
    expect(d.desvioPadraoAmostral).toBeCloseTo(Math.sqrt(0.212 / 4), 12);
    expect(d.coeficienteVariacao).toBeCloseTo(d.desvioPadraoAmostral / 5.74, 12);
    expect(d.spreadRelativo).toBeCloseTo(0.6 / 5.74, 12);
    expect(d.dispersaoRelativaMediana).toBeCloseTo(0.2 / 5.7, 12);
    expect(dispersaoInterquartil([1, 2, 3]).ok).toBe(false);
    expect(dispersaoInterquartil([1, 2, 3], { nMinimo: 3 }).ok).toBe(true);
    expect(dispersaoInterquartil([1, 2], { nMinimo: 1 }).ok).toBe(false); // mínimo absoluto 3
    const e = dispersaoInterquartil([1, 2, NaN, 4]);
    expect(e.ok === false && e.codigo).toBe('entrada-invalida');
    const zero = ok<{ coeficienteVariacao: number | null }>(dispersaoInterquartil([-1, 0, 1, 0]));
    expect(zero.coeficienteVariacao).toBeNull();
  });
  it('Jevons: média geométrica e reversão temporal P01 · P10 = 1', () => {
    expect(ok<{ mediaGeometrica: number }>(mediaGeometricaJevons([1, 4, 16])).mediaGeometrica).toBeCloseTo(4, 12);
    const p0 = [4.5, 5.1, 6.2, 3.9], p1 = [5.0, 5.6, 6.0, 4.4];
    const p01 = ok<{ indice: number; variacaoPct: number }>(indiceElementarJevons(p1, p0));
    const p10 = ok<{ indice: number }>(indiceElementarJevons(p0, p1));
    expect(p01.indice * p10.indice).toBeCloseTo(1, 12);
    expect(p01.variacaoPct).toBeCloseTo((p01.indice - 1) * 100, 12);
    expect(ok<{ indice: number }>(indiceElementarJevons([2, 2, 2], [1, 1, 1])).indice).toBeCloseTo(2, 12);
    expect(mediaGeometricaJevons([1, 0, 3]).ok).toBe(false);
    expect(mediaGeometricaJevons([1, -2, 3]).ok).toBe(false);
    expect(mediaGeometricaJevons([1, 2]).ok).toBe(false);
    expect(mediaGeometricaJevons([1, 2], 2).ok).toBe(true);
    const dif = indiceElementarJevons([1, 2, 3, 4], [1, 2, 3]);
    expect(dif.ok && dif.avisos.length).toBe(1);
  });
  it('MAD de Iglewicz & Hoaglin: escore Z modificado e limiar 3,5', () => {
    const d = ok<{ limpos: number[]; removidos: number[]; mediana: number; mad: number; usouFallbackMeanAd: boolean; escores: number[] }>(filtrarOutliersMad([10, 11, 12, 10, 11, 12, 11, 100]));
    expect(d.mediana).toBe(11);
    expect(d.mad).toBe(1);
    expect(d.removidos).toEqual([100]);
    expect(d.escores[7]).toBeCloseTo(0.6744897501960817 * 89, 10);
    expect(d.usouFallbackMeanAd).toBe(false);
    expect(d.limpos).toHaveLength(7);
  });
  it('MAD = 0 usa o fallback 1,2533·meanAD; tudo igual → nenhum outlier', () => {
    const d = ok<{ removidos: number[]; usouFallbackMeanAd: boolean; escores: number[]; mad: number }>(filtrarOutliersMad([5, 5, 5, 5, 5, 5, 50]));
    expect(d.mad).toBe(0);
    expect(d.usouFallbackMeanAd).toBe(true);
    expect(d.removidos).toEqual([50]);
    expect(d.escores[6]).toBeCloseTo(45 / (1.2533141373155001 * (45 / 7)), 10);
    const t = ok<{ removidos: number[]; escores: number[] }>(filtrarOutliersMad([7, 7, 7, 7]));
    expect(t.removidos).toEqual([]);
    expect(t.escores.every(e => e === 0)).toBe(true);
    expect(filtrarOutliersMad([1, 2]).ok).toBe(false);
    expect(filtrarOutliersMad([1, 2, NaN]).ok).toBe(false);
    expect(filtrarOutliersMad([1, 2, 3], 0).ok).toBe(false);
  });
  it('HHI (CADE) e Gini: monopólio 10.000, duopólio 5.000, Lorenz discreto', () => {
    expect(ok<{ hhiCade: number; hhiNormalizado: number; classificacaoCade: string }>(concentracaoHhiGini([100]))).toMatchObject({ hhiCade: 10000, hhiNormalizado: 1, classificacaoCade: 'altamente-concentrado' });
    expect(ok<{ hhiCade: number; hhiNormalizado: number; classificacaoCade: string; gini: number }>(concentracaoHhiGini([50, 50]))).toMatchObject({ hhiCade: 5000, hhiNormalizado: 0, classificacaoCade: 'altamente-concentrado', gini: 0 });
    const igual = ok<{ hhiCade: number; hhiNormalizado: number; gini: number; classificacaoCade: string }>(concentracaoHhiGini(Array(10).fill(3)));
    expect(igual.hhiCade).toBeCloseTo(1000, 9);
    expect(igual.hhiNormalizado).toBeCloseTo(0, 12);
    expect(igual.gini).toBeCloseTo(0, 12);
    expect(igual.classificacaoCade).toBe('nao-concentrado');
    expect(ok<{ gini: number }>(concentracaoHhiGini([0, 0, 0, 10])).gini).toBeCloseTo(0.75, 12);
    expect(ok<{ classificacaoCade: string }>(concentracaoHhiGini([60, 20, 10, 10])).classificacaoCade).toBe('altamente-concentrado'); // 3600+400+100+100 = 4200
    expect(ok<{ classificacaoCade: string }>(concentracaoHhiGini([30, 30, 20, 10, 10])).classificacaoCade).toBe('moderadamente-concentrado'); // 900+900+400+100+100 = 2400
    expect(concentracaoHhiGini([1, -1]).ok).toBe(false);
    expect(concentracaoHhiGini([0, 0]).ok).toBe(false);
    expect(concentracaoHhiGini([]).ok).toBe(false);
  });
});

describe('correlação de Pearson e Spearman', () => {
  const ax = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
  const ay = [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68];
  it('quarteto de Anscombe (I): r ≈ 0,81642, t com 9 gl e IC de Fisher', () => {
    const d = ok<{ n: number; r: number; t: number; gl: number; pValor: number; ic: { inferior: number; superior: number; nivel: number }; ressalva: string }>(correlacaoPearson(ax, ay));
    expect(d.r).toBeCloseTo(0.81642, 5);
    expect(d.gl).toBe(9);
    expect(d.t).toBeCloseTo(d.r * Math.sqrt(9 / (1 - d.r ** 2)), 10);
    expect(d.pValor).toBeCloseTo(0.00217, 4); // p do coeficiente em Anscombe I (R: cor.test)
    const z = Math.atanh(d.r), se = 1 / Math.sqrt(8);
    expect(d.ic.inferior).toBeCloseTo(Math.tanh(z - 1.959963984540054 * se), 10);
    expect(d.ic.superior).toBeCloseTo(Math.tanh(z + 1.959963984540054 * se), 10);
    expect(d.ic.inferior).toBeLessThan(d.r);
    expect(d.ic.superior).toBeGreaterThan(d.r);
    expect(d.ressalva).toMatch(/não é causalidade/);
    const largo = ok<{ ic: { inferior: number; superior: number } }>(correlacaoPearson(ax, ay, { nivel: 0.99 }));
    expect(largo.ic.superior - largo.ic.inferior).toBeGreaterThan(d.ic.superior - d.ic.inferior);
    // os 4 conjuntos de Anscombe têm o mesmo r (propriedade do quarteto)
    const y2 = [9.14, 8.14, 8.74, 8.77, 9.26, 8.1, 6.13, 3.1, 9.13, 7.26, 4.74];
    expect(ok<{ r: number }>(correlacaoPearson(ax, y2)).r).toBeCloseTo(0.81624, 5);
  });
  it('rejeições: n < 4, variância zero, comprimentos diferentes, não finitos, nível inválido', () => {
    const curto = correlacaoPearson([1, 2, 3], [1, 2, 4]);
    expect(curto.ok === false && curto.codigo).toBe('amostra-insuficiente');
    const zero = correlacaoPearson([1, 1, 1, 1], [1, 2, 3, 4]);
    expect(zero.ok === false && zero.codigo).toBe('variancia-nula');
    expect(correlacaoPearson([1, 2, 3, 4], [1, 2, 3]).ok).toBe(false);
    expect(correlacaoPearson([1, 2, 3, NaN], [1, 2, 3, 4]).ok).toBe(false);
    expect(correlacaoPearson([1, 2, 3, 4], [1, 2, 3, 5], { nivel: 1 }).ok).toBe(false);
    expect(correlacaoPearson([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], { nMinimo: 6 }).ok).toBe(false);
  });
  it('|r| = 1 não gera NaN: pValor = 0 e IC = [r, r]', () => {
    const d = ok<{ r: number; pValor: number; t: number; ic: { inferior: number; superior: number } }>(correlacaoPearson([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]));
    expect(d.r).toBeCloseTo(1, 14);
    expect(d.pValor).toBe(0);
    expect(d.ic).toMatchObject({ inferior: d.r, superior: d.r });
    expect(Number.isNaN(d.t)).toBe(false);
    expect(ok<{ ic: { inferior: number } }>(correlacaoPearson([1, 2, 3, 4], [4, 3, 2, 1])).ic.inferior).toBe(-1);
  });
  it('Spearman com empates: postos médios exatos', () => {
    const d = ok<{ n: number; rho: number; empatesX: number; empatesY: number; pValor: number; gl: number }>(correlacaoSpearman([1, 2, 2, 4, 5], [2, 1, 3, 3, 5]));
    // postos x = 1; 2,5; 2,5; 4; 5 — postos y = 2; 1; 3,5; 3,5; 5 → Pearson dos postos
    const rx = [1, 2.5, 2.5, 4, 5], ry = [2, 1, 3.5, 3.5, 5];
    const mx = 3, my = 3;
    const esperado = rx.reduce((a, v, i) => a + (v - mx) * (ry[i] - my), 0) / Math.sqrt(rx.reduce((a, v) => a + (v - mx) ** 2, 0) * ry.reduce((a, v) => a + (v - my) ** 2, 0));
    expect(d.rho).toBeCloseTo(esperado, 13);
    expect(d.rho).toBeCloseTo(0.7631578947368421, 10);
    expect(d.empatesX).toBe(1);
    expect(d.empatesY).toBe(1);
    expect(d.gl).toBe(3);
  });
  it('Spearman: monotônica não linear dá ρ = 1; aviso para n < 10; IC de Fieller; robusto a outlier', () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const mono = correlacaoSpearman(x, x.map(v => v ** 5));
    expect(mono.ok && mono.dados.rho).toBeCloseTo(1, 14);
    expect(mono.ok && mono.dados.pValor).toBe(0);
    expect(mono.ok && mono.avisos).toEqual([]);
    const peq = correlacaoSpearman([1, 2, 3, 4, 5, 6], [2, 1, 4, 3, 6, 5]);
    expect(peq.ok && peq.avisos[0]).toMatch(/n = 6 < 10/);
    const d = ok<{ rho: number; ic: { inferior: number; superior: number } }>(peq);
    expect(d.ic.inferior).toBeCloseTo(Math.tanh(Math.atanh(d.rho) - 1.959963984540054 * Math.sqrt(1.06 / 3)), 10);
    expect(d.ic.superior).toBeCloseTo(Math.tanh(Math.atanh(d.rho) + 1.959963984540054 * Math.sqrt(1.06 / 3)), 10);
    const out = correlacaoSpearman([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2, 3, 4, 5, 6, 7, 8, 9, 1e9]);
    expect(out.ok && out.dados.rho).toBeCloseTo(1, 14);
    expect(correlacaoSpearman([3, 3, 3, 3], [1, 2, 3, 4]).ok).toBe(false);
    expect(correlacaoSpearman([1, 2, 3], [1, 2, 3]).ok).toBe(false);
  });
});

/** NIST StRD, Linear Regression, Norris (nível de dificuldade: menor); valores certificados com 15 dígitos. */
const NORRIS: Array<[number, number]> = [
  [0.1, 0.2], [338.8, 337.4], [118.1, 118.2], [888.0, 884.6], [9.2, 10.1], [228.1, 226.5], [668.5, 666.3], [998.5, 996.3], [449.1, 448.6],
  [778.9, 777.0], [559.2, 558.2], [0.3, 0.4], [0.1, 0.6], [778.1, 775.5], [668.8, 666.9], [339.3, 338.0], [448.9, 447.5], [10.8, 11.6],
  [557.7, 556.0], [228.3, 228.1], [998.0, 995.8], [888.8, 887.6], [119.6, 120.2], [0.3, 0.3], [0.6, 0.3], [557.6, 556.8], [339.3, 339.1],
  [888.0, 887.2], [998.5, 999.0], [778.9, 779.0], [10.2, 11.1], [117.6, 118.3], [228.9, 229.2], [668.4, 669.1], [449.2, 448.9], [0.2, 0.5],
];

describe('MQO: NIST Norris, regressão múltipla, HC1, Durbin–Watson, VIF, hedônica', () => {
  it('Norris (36 pontos): β₀, β₁, R², erros-padrão e desvio residual certificados', () => {
    expect(NORRIS).toHaveLength(36);
    const y = NORRIS.map(p => p[0]), x = NORRIS.map(p => p[1]);
    const d = ok<{ n: number; glResiduais: number; intercepto: { estimativa: number; erroPadrao: number; vif: number | null; pValor: number }; inclinacao: { estimativa: number; erroPadrao: number; vif: number | null; ic: { inferior: number; superior: number } }; rQuadrado: number; erroPadraoResidual: number; fGlobal: number; pValorF: number; vedacaoR2: string }>(regressaoLinearSimples(x, y));
    expect(d.n).toBe(36);
    expect(d.glResiduais).toBe(34);
    expect(d.intercepto.estimativa).toBeCloseTo(-0.262323073774029, 9);
    expect(d.inclinacao.estimativa).toBeCloseTo(1.00211681802045, 11);
    expect(d.rQuadrado).toBeCloseTo(0.999993745883712, 12);
    expect(d.erroPadraoResidual).toBeCloseTo(0.884796396144373, 10);
    expect(d.intercepto.erroPadrao).toBeCloseTo(0.232818234301152, 10);
    expect(d.inclinacao.erroPadrao).toBeCloseTo(0.429796848199937e-3, 12);
    expect(d.fGlobal / 5436385.54079785).toBeCloseTo(1, 10); // F certificado pelo NIST
    expect(d.pValorF).toBeLessThan(1e-12);
    expect(d.inclinacao.vif).toBe(1);
    expect(d.intercepto.vif).toBeNull();
    expect(d.inclinacao.ic.inferior).toBeLessThan(d.inclinacao.estimativa);
    expect(d.vedacaoR2).toMatch(/não é probabilidade/);
  });
  it('regressão múltipla k = 2 (n = 10) confere com solução exata em frações racionais', () => {
    const x1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], x2 = [2, 1, 4, 3, 6, 5, 8, 9, 7, 10];
    const y = [3.1, 4.9, 7.2, 8.8, 12.1, 12.7, 16.4, 18.3, 18.9, 23.0];
    const X = x1.map((v, i) => [v, x2[i]]);
    const d = ok<{ n: number; k: number; p: number; glResiduais: number; coeficientes: Array<{ nome: string; estimativa: number; erroPadrao: number; erroPadraoClassico: number; erroPadraoHc1: number; vif: number | null; pValor: number }>; rQuadrado: number; rQuadradoAjustado: number; fGlobal: number; pValorF: number; durbinWatson: number; erroPadraoResidual: number; residuos: number[]; ajustados: number[]; tipoErroPadrao: string }>(regressaoMultiplaMqo(y, X, { nomesVariaveis: ['area', 'quartos'] }));
    expect([d.n, d.k, d.p, d.glResiduais]).toEqual([10, 2, 3, 7]);
    expect(d.coeficientes.map(c => c.nome)).toEqual(['(Intercepto)', 'area', 'quartos']);
    const beta = [0.4711320754716981, 1.6888364779874214, 0.5055031446540881];
    d.coeficientes.forEach((c, j) => expect(c.estimativa).toBeCloseTo(beta[j], 12));
    expect(d.rQuadrado).toBeCloseTo(0.9970613496618386, 12);
    expect(d.rQuadradoAjustado).toBeCloseTo(0.9962217352795066, 12);
    expect(d.fGlobal).toBeCloseTo(1187.5229517778323, 8);
    expect(d.pValorF).toBeLessThan(1e-8);
    expect(d.erroPadraoResidual).toBeCloseTo(0.40366526034315436, 12);
    const se = [0.2798140339308942, 0.11870640763884746, 0.11870640763884746];
    const hc1 = [0.3140650426554565, 0.10298357495616457, 0.11149183478318861];
    d.coeficientes.forEach((c, j) => { expect(c.erroPadraoClassico).toBeCloseTo(se[j], 12); expect(c.erroPadraoHc1).toBeCloseTo(hc1[j], 12); expect(c.erroPadrao).toBeCloseTo(se[j], 12); });
    expect(d.durbinWatson).toBeCloseTo(2.507899651933365, 12);
    expect(d.coeficientes[0].vif).toBeNull();
    expect(d.coeficientes[1].vif).toBeCloseTo(7.134433962264147, 10);
    expect(d.coeficientes[2].vif).toBeCloseTo(7.134433962264147, 10);
    expect(d.residuos.reduce((a, v) => a + v, 0)).toBeCloseTo(0, 12);
    d.ajustados.forEach((a, i) => expect(a + d.residuos[i]).toBeCloseTo(y[i], 12));
    // seleção do erro-padrão HC1 troca erroPadrao, estatística t e p-valor
    const h = ok<{ tipoErroPadrao: string; coeficientes: Array<{ erroPadrao: number; estatisticaT: number }> }>(regressaoMultiplaMqo(y, X, { errosPadrao: 'hc1' }));
    expect(h.tipoErroPadrao).toBe('hc1');
    expect(h.coeficientes[1].erroPadrao).toBeCloseTo(hc1[1], 12);
    expect(h.coeficientes[1].estatisticaT).toBeCloseTo(beta[1] / hc1[1], 10);
  });
  it('sem intercepto: R² não centrado, F omitido e aviso', () => {
    const r = regressaoMultiplaMqo([2.1, 3.9, 6.2, 7.8, 10.1], [[1], [2], [3], [4], [5]], { incluirIntercepto: false });
    const d = ok<{ p: number; fGlobal: number | null; coeficientes: Array<{ estimativa: number }> }>(r);
    expect(d.p).toBe(1);
    expect(d.fGlobal).toBeNull();
    expect(d.coeficientes[0].estimativa).toBeCloseTo((2.1 + 7.8 + 18.6 + 31.2 + 50.5) / 55, 12);
    expect(r.ok && r.avisos.length).toBeGreaterThan(0);
  });
  it('rejeita matriz colinear, amostra curta, y constante, entradas inválidas', () => {
    const y = [1, 3, 2, 5, 4, 6];
    const colinear = regressaoMultiplaMqo(y, [[1, 2], [2, 4], [3, 6], [4, 8], [5, 10], [6, 12]]);
    expect(colinear.ok === false && colinear.codigo).toBe('colinearidade-perfeita');
    const constante = regressaoLinearSimples([3, 3, 3, 3, 3], [1, 2, 3, 4, 5]);
    expect(constante.ok === false && constante.codigo).toBe('colinearidade-perfeita');
    const curta = regressaoMultiplaMqo([1, 2, 4], [[1], [2], [3]]);
    expect(curta.ok === false && curta.codigo).toBe('amostra-insuficiente');
    const ycte = regressaoMultiplaMqo([2, 2, 2, 2, 2], [[1], [2], [3], [4], [5]]);
    expect(ycte.ok === false && ycte.codigo).toBe('variancia-nula');
    expect(regressaoMultiplaMqo([1, 2, NaN, 4, 5], [[1], [2], [3], [4], [5]]).ok).toBe(false);
    expect(regressaoMultiplaMqo([1, 2, 3, 4, 5], [[1], [2], [3], [4]]).ok).toBe(false);
    expect(regressaoMultiplaMqo([1, 2, 3, 4, 5], [[1], [2], [3], [4], [5]], { nomesVariaveis: ['a', 'b'] }).ok).toBe(false);
    expect(regressaoLinearSimples([1, 2, 3], [1, 2]).ok).toBe(false);
    // ajuste perfeito não gera NaN em p-valores
    const perfeito = ok<{ intercepto: { pValor: number }; inclinacao: { pValor: number } }>(regressaoLinearSimples([1, 2, 3, 4, 5], [3, 5, 7, 9, 11]));
    expect([perfeito.intercepto.pValor, perfeito.inclinacao.pValor].some(Number.isNaN)).toBe(false);
  });
  it('VIF alto em preditores quase colineares; VIF = 1 para preditores ortogonais', () => {
    const x1 = [1, 2, 3, 4, 5, 6, 7, 8], x2 = [1.01, 2.0, 3.02, 3.99, 5.01, 6.0, 7.02, 7.99];
    const y = [2, 4.1, 5.9, 8.2, 9.8, 12.1, 14.2, 15.8];
    const alto = ok<{ coeficientes: Array<{ vif: number | null }> }>(regressaoMultiplaMqo(y, x1.map((v, i) => [v, x2[i]])));
    expect(alto.coeficientes[1].vif).toBeGreaterThan(100);
    const ort = ok<{ coeficientes: Array<{ vif: number | null }> }>(regressaoMultiplaMqo([1, 3, 2, 5, 4, 6, 8, 7], [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]));
    expect(ort.coeficientes[1].vif).toBeCloseTo(1, 12);
  });
  it('hedônica log-linear: recupera β e efeito exato 100·(e^β − 1) de Halvorsen–Palmquist', () => {
    const area = [50, 60, 70, 80, 90, 100, 55, 65, 85, 95], piscina = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0];
    const ruido = [0.01, -0.02, 0.015, -0.01, 0.02, -0.015, 0.005, -0.005, 0.01, -0.01];
    const precos = area.map((a, i) => Math.exp(10 + 0.01 * a + 0.2 * piscina[i] + ruido[i]));
    const d = ok<{ coeficientes: Array<{ nome: string; estimativa: number; efeitoPercentualExatoPct: number | null }> }>(regressaoHedonicaLogLinear(precos, area.map((a, i) => [a, piscina[i]]), { nomesAtributos: ['area', 'piscina'] }));
    expect(d.coeficientes[0].efeitoPercentualExatoPct).toBeNull();
    expect(d.coeficientes[2].estimativa).toBeCloseTo(0.2, 1);
    expect(d.coeficientes[2].efeitoPercentualExatoPct).toBeCloseTo(100 * (Math.exp(d.coeficientes[2].estimativa) - 1), 10);
    expect(d.coeficientes[2].efeitoPercentualExatoPct!).toBeGreaterThan(100 * d.coeficientes[2].estimativa); // exato > aproximação linear
    expect(regressaoHedonicaLogLinear([100, 0, 300, 400, 500], [[1], [2], [3], [4], [5]]).ok).toBe(false);
    expect(regressaoHedonicaLogLinear([100, -2, 300, 400, 500], [[1], [2], [3], [4], [5]]).ok).toBe(false);
    const col = regressaoHedonicaLogLinear([100, 120, 150, 170, 200, 230], [[1, 2], [2, 4], [3, 6], [4, 8], [5, 10], [6, 12]]);
    expect(col.ok === false && col.codigo).toBe('colinearidade-perfeita');
  });
});

describe('séries temporais clássicas', () => {
  const S = [5, 3, -2, -6, -4, 1, 4, 6, 2, -3, -5, -1]; // soma 0
  it('média móvel centrada: ímpar simétrica e par 2×m', () => {
    expect(ok<{ valores: Array<number | null> }>(mediaMovelCentrada([1, 2, 3, 4, 5, 6], 3)).valores).toEqual([null, 2, 3, 4, 5, null]);
    expect(ok<{ valores: Array<number | null> }>(mediaMovelCentrada([1, 2, 3, 4, 5, 6, 7], 4)).valores).toEqual([null, null, 3, 4, 5, null, null]);
    const m12 = ok<{ valores: Array<number | null> }>(mediaMovelCentrada(Array.from({ length: 24 }, (_, i) => 10 + 2 * i + S[i % 12]), 12)).valores;
    expect(m12.slice(0, 6).every(v => v === null)).toBe(true);
    expect(m12[6]).toBeCloseTo(10 + 2 * 6, 12);
    expect(mediaMovelCentrada([1, 2, 3], 4).ok).toBe(false);
    expect(mediaMovelCentrada([1, 2, NaN], 1).ok).toBe(false);
    expect(mediaMovelCentrada([1, 2, 3], 0).ok).toBe(false);
  });
  it('decomposição aditiva (m = 12): recupera tendência linear e sazonalidade exatas', () => {
    const y = Array.from({ length: 72 }, (_, i) => 100 + 2 * i + S[i % 12]);
    const d = ok<{ modo: string; tendencia: Array<number | null>; sazonal: number[]; indicesSazonais: number[]; residuo: Array<number | null>; dessazonalizada: number[] }>(decomposicaoSazonalClassica(y, 12));
    expect(d.modo).toBe('aditivo');
    d.indicesSazonais.forEach((s, j) => expect(s).toBeCloseTo(S[j], 10));
    expect(d.indicesSazonais.reduce((a, v) => a + v, 0)).toBeCloseTo(0, 12);
    expect(d.tendencia[30]).toBeCloseTo(160, 10);
    expect(d.tendencia[0]).toBeNull();
    expect(d.residuo[30]).toBeCloseTo(0, 10);
    expect(d.residuo[71]).toBeNull();
    expect(d.dessazonalizada[40]).toBeCloseTo(180, 10);
  });
  it('decomposição multiplicativa (m = 12): índices com média 1 e recuperação aproximada', () => {
    const F = S.map(s => 1 + s / 100);
    const y = Array.from({ length: 72 }, (_, i) => (100 + 0.5 * i) * F[i % 12]);
    const d = ok<{ modo: string; indicesSazonais: number[]; tendencia: Array<number | null> }>(decomposicaoSazonalClassica(y, 12, 'multiplicativo'));
    expect(d.modo).toBe('multiplicativo');
    expect(d.indicesSazonais.reduce((a, v) => a + v, 0) / 12).toBeCloseTo(1, 12);
    d.indicesSazonais.forEach((s, j) => expect(s).toBeCloseTo(F[j], 3));
    expect(d.tendencia[30]).toBeCloseTo(115, 0);
  });
  it('decomposição: exige n ≥ 2m, período ≥ 2 e valores > 0 no multiplicativo', () => {
    const curta = decomposicaoSazonalClassica(Array(23).fill(1).map((v, i) => v + i), 12);
    expect(curta.ok === false && curta.codigo).toBe('amostra-insuficiente');
    expect(decomposicaoSazonalClassica([1, 2, 3, 4], 1).ok).toBe(false);
    const neg = decomposicaoSazonalClassica(Array.from({ length: 24 }, (_, i) => (i === 3 ? 0 : 5 + i)), 12, 'multiplicativo');
    expect(neg.ok === false && neg.codigo).toBe('dominio-invalido');
    expect(decomposicaoSazonalClassica([1, 2, NaN, 4], 2).ok).toBe(false);
  });
  it('ACF e Ljung–Box: r₁ de 1..5 = 0,4; série tendenciosa rejeita ruído branco; Q bate com a fórmula', () => {
    const peq = ok<{ acf: Array<{ r: number }> }>(autocorrelacaoAcf([1, 2, 3, 4, 5], 2));
    expect(peq.acf[0].r).toBeCloseTo(0.4, 12);
    const y = Array.from({ length: 40 }, (_, i) => i + Math.sin(i));
    const d = ok<{ n: number; acf: Array<{ lag: number; r: number; significativoBartlett: boolean }>; bandaBartlett95: number; ljungBoxQ: number; ljungBoxGl: number; ljungBoxPValor: number }>(autocorrelacaoAcf(y, 5));
    expect(d.bandaBartlett95).toBeCloseTo(1.959964 / Math.sqrt(40), 6);
    expect(d.acf[0].significativoBartlett).toBe(true);
    const q = 40 * 42 * d.acf.reduce((a, p) => a + p.r ** 2 / (40 - p.lag), 0);
    expect(d.ljungBoxQ).toBeCloseTo(q, 10);
    expect(d.ljungBoxGl).toBe(5);
    expect(d.ljungBoxPValor).toBeLessThan(1e-6);
    // ruído pseudoaleatório determinístico: não rejeita ruído branco
    let s = 12345; const ruido = Array.from({ length: 200 }, () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; });
    const br = ok<{ ljungBoxPValor: number }>(autocorrelacaoAcf(ruido, 10));
    expect(br.ljungBoxPValor).toBeGreaterThan(0.01);
    expect(autocorrelacaoAcf([3, 3, 3, 3, 3], 2).ok === false).toBe(true);
    expect(autocorrelacaoAcf([1, 2, 3], 5).ok).toBe(false);
    expect(autocorrelacaoAcf([1, 2, 3, 4, 5], 0).ok).toBe(false);
  });
  it('Holt linear: reproduz tendência exata, intervalos crescentes e grade determinística', () => {
    const linear = ok<{ nivelFinal: number; tendenciaFinal: number; previsoes: Array<{ pontual: number; inferior: number; superior: number }>; sigmaResidual: number }>(suavizacaoHoltLinear(Array.from({ length: 12 }, (_, i) => 2 + 3 * i), { alfa: 0.5, beta: 0.3, horizonte: 3 }));
    expect(linear.tendenciaFinal).toBeCloseTo(3, 12);
    expect(linear.previsoes[2].pontual).toBeCloseTo(2 + 3 * 14, 10);
    expect(linear.sigmaResidual).toBeCloseTo(0, 10);
    const ruido = [0.4, -0.6, 0.9, -0.2, -0.8, 0.5, 0.7, -0.9, 0.3, 0.1, -0.5, 0.8, -0.3, 0.6, -0.7];
    const y = ruido.map((e, i) => 10 + 1.5 * i + e);
    const a = ok<{ alfa: number; beta: number; ajustados: number[]; residuos: number[]; previsoes: Array<{ horizonte: number; pontual: number; inferior: number; superior: number }>; sigmaResidual: number }>(suavizacaoHoltLinear(y, { horizonte: 8 }));
    const b = ok<{ alfa: number; beta: number }>(suavizacaoHoltLinear(y, { horizonte: 8 }));
    expect(a.alfa).toBe(b.alfa);
    expect(a.alfa).toBeGreaterThanOrEqual(0.05);
    expect(a.beta).toBeLessThanOrEqual(0.95);
    expect(a.previsoes).toHaveLength(8);
    for (let i = 1; i < 8; i++) expect(a.previsoes[i].superior - a.previsoes[i].inferior).toBeGreaterThan(a.previsoes[i - 1].superior - a.previsoes[i - 1].inferior);
    a.previsoes.forEach(p => { expect(p.inferior).toBeLessThan(p.pontual); expect(p.superior).toBeGreaterThan(p.pontual); });
    expect(a.ajustados).toHaveLength(15);
    a.residuos.forEach((e, i) => expect(e).toBeCloseTo(y[i] - a.ajustados[i], 12));
    expect(a.previsoes[7].pontual).toBeGreaterThan(y[14]);
    expect(suavizacaoHoltLinear([1, 2, 3, 4]).ok).toBe(false);
    expect(suavizacaoHoltLinear(y, { alfa: 1.5 }).ok).toBe(false);
    expect(suavizacaoHoltLinear(y, { horizonte: 0 }).ok).toBe(false);
    expect(suavizacaoHoltLinear([...y.slice(0, 5), NaN]).ok).toBe(false);
  });
  it('CAGR: (V_T/V_0)^(1/T) − 1', () => {
    const d = ok<{ cagr: number; cagrPct: number; periodos: number }>(taxaCrescimentoComposta(100, 200, 5));
    expect(d.cagr).toBeCloseTo(0.14869835499703500, 12);
    expect((1 + d.cagr) ** 5).toBeCloseTo(2, 12);
    expect(d.cagrPct).toBeCloseTo(14.8698355, 6);
    expect(ok<{ cagr: number }>(taxaCrescimentoComposta(100, 50, 1)).cagr).toBeCloseTo(-0.5, 12);
    expect(taxaCrescimentoComposta(0, 10, 2).ok).toBe(false);
    expect(taxaCrescimentoComposta(10, -1, 2).ok).toBe(false);
    expect(taxaCrescimentoComposta(10, 20, 0).ok).toBe(false);
    expect(taxaCrescimentoComposta(10, NaN, 2).ok).toBe(false);
  });
});

describe('métodos aplicados do catálogo (#5, #6, #11, #15, #18, #20)', () => {
  it('#5 poder de compra do salário mínimo (DIEESE)', () => {
    const d = ok<{ salarioReal: number; horasTrabalhoCesta: number; cestasPorSalario: number }>(poderCompraSalarioMinimo(1000, 500, 100, 125));
    expect(d.salarioReal).toBeCloseTo(800, 12);
    expect(d.horasTrabalhoCesta).toBeCloseTo(110, 12);
    expect(d.cestasPorSalario).toBeCloseTo(2, 12);
    expect(poderCompraSalarioMinimo(0, 500, 100, 125).ok).toBe(false);
    expect(poderCompraSalarioMinimo(1000, 500, 100, NaN).ok).toBe(false);
  });
  it('#6 inflação pessoal de Laspeyres: pesos pelo gasto inicial', () => {
    const d = ok<{ inflacaoPct: number; pesos: number[] }>(inflacaoPessoalLaspeyres([{ gastoInicial: 100, variacaoPct: 10 }, { gastoInicial: 300, variacaoPct: 2 }]));
    expect(d.pesos).toEqual([0.25, 0.75]);
    expect(d.inflacaoPct).toBeCloseTo(4, 12);
    expect(inflacaoPessoalLaspeyres([]).ok).toBe(false);
    expect(inflacaoPessoalLaspeyres([{ gastoInicial: 0, variacaoPct: 1 }]).ok).toBe(false);
    expect(inflacaoPessoalLaspeyres([{ gastoInicial: 1, variacaoPct: -100 }]).ok).toBe(false);
    expect(inflacaoPessoalLaspeyres([{ gastoInicial: -1, variacaoPct: 1 }]).ok).toBe(false);
  });
  it('#11 volatilidade de Pedersen = ½·Σ|Δv|', () => {
    expect(ok<{ volatilidade: number }>(volatilidadeEleitoralPedersen([40, 35, 25], [30, 40, 30])).volatilidade).toBeCloseTo(10, 12);
    expect(ok<{ volatilidade: number }>(volatilidadeEleitoralPedersen([100, 0], [0, 100])).volatilidade).toBeCloseTo(100, 12);
    const aviso = volatilidadeEleitoralPedersen([40, 35], [30, 40]);
    expect(aviso.ok && aviso.avisos).toHaveLength(1);
    expect(volatilidadeEleitoralPedersen([1, 2], [1]).ok).toBe(false);
    expect(volatilidadeEleitoralPedersen([1, NaN], [1, 2]).ok).toBe(false);
    expect(volatilidadeEleitoralPedersen([-1, 2], [1, 2]).ok).toBe(false);
  });
  it('#15 aderência à uniforme (χ² de Pearson)', () => {
    const uni = ok<{ chiQuadrado: number; pValor: number }>(aderenciaUniformeQuiQuadrado([10, 10, 10, 10]));
    expect(uni.chiQuadrado).toBe(0);
    expect(uni.pValor).toBe(1);
    const d = ok<{ chiQuadrado: number; gl: number; pValor: number; esperado: number }>(aderenciaUniformeQuiQuadrado([20, 10, 10, 0]));
    expect(d.chiQuadrado).toBeCloseTo(20, 12);
    expect(d.gl).toBe(3);
    const x = 20; // gl = 3: Q = erfc(√(x/2)) + √(2x/π)·e^(−x/2); erfc via 2·(1 − Φ(√x))
    expect(d.pValor).toBeCloseTo(2 * (1 - normalPadraoCdf(Math.sqrt(x))) + Math.sqrt((2 * x) / Math.PI) * Math.exp(-x / 2), 10);
    const pequeno = aderenciaUniformeQuiQuadrado([3, 1, 2]);
    expect(pequeno.ok && pequeno.avisos[0]).toMatch(/Cochran/);
    expect(aderenciaUniformeQuiQuadrado([5]).ok).toBe(false);
    expect(aderenciaUniformeQuiQuadrado([1.5, 2]).ok).toBe(false);
    expect(aderenciaUniformeQuiQuadrado([0, 0]).ok).toBe(false);
  });
  it('#18 acessibilidade de moradia (median multiple, classes Demographia)', () => {
    expect(ok<{ razao: number; classificacao: string }>(acessibilidadeMoradia(300_000, 120_000))).toMatchObject({ razao: 2.5, classificacao: 'acessivel' });
    expect(ok<{ classificacao: string }>(acessibilidadeMoradia(350_000, 100_000)).classificacao).toBe('moderadamente-inacessivel');
    expect(ok<{ razao: number; classificacao: string }>(acessibilidadeMoradia(500_000, 100_000))).toMatchObject({ razao: 5, classificacao: 'seriamente-inacessivel' });
    expect(ok<{ classificacao: string }>(acessibilidadeMoradia(600_000, 100_000)).classificacao).toBe('severamente-inacessivel');
    expect(acessibilidadeMoradia(1, 0).ok).toBe(false);
  });
  it('#20 incidência de dengue por 100 mil com IC de Poisson (via taxaPor100mil)', () => {
    const d = ok<{ taxa: number; ic: { inferior: number; superior: number } }>(incidenciaDenguePor100mil(250, 400_000));
    expect(d.taxa).toBeCloseTo(62.5, 10);
    expect(d.ic.inferior).toBeLessThan(62.5);
    expect(d.ic.superior).toBeGreaterThan(62.5);
    expect(ok<{ taxa: number; ic: { inferior: number } }>(incidenciaDenguePor100mil(0, 100_000)).ic.inferior).toBe(0);
    expect(incidenciaDenguePor100mil(5, 0).ok).toBe(false);
    expect(incidenciaDenguePor100mil(5, 1000, 0.5).ok).toBe(false);
  });
});

describe('contratos batch Colab e ponto de entrada', () => {
  it('7 fichas formais com fórmula, premissas e citações completas', () => {
    expect(CONTRATOS_BATCH_COLAB.map(f => f.id)).toEqual(['inferencia-ecologica', 'ivs-idhm', 'x13-arima-seats', 'spi-etccdi', 'dinamismo-economico', 'cidades-similares', 'capacidade-saude']);
    for (const f of CONTRATOS_BATCH_COLAB) {
      expect(f.formula, f.id).not.toBe('');
      expect(f.premissas.nMinimo, f.id).toBeGreaterThanOrEqual(1);
      expect(f.premissas.tratamentoOutliers, f.id).not.toBe('');
      expect(f.premissas.hipoteses.length, f.id).toBeGreaterThan(0);
      expect(f.premissas.vedacoes.length, f.id).toBeGreaterThan(0);
      expect(f.citacoes.length, f.id).toBeGreaterThan(0);
      for (const c of f.citacoes) { expect(c.url).toMatch(/^https?:\/\//); expect(c.ano).toBeGreaterThan(1800); expect(c.autor).not.toBe(''); expect(c.obra).not.toBe(''); expect(c.publicacao).not.toBe(''); }
    }
  });
  it('índice reexporta o motor e os métodos de lib/metodos', () => {
    for (const nome of ['lnGamma', 'tStudentQuantil', 'medianaEstratificadaOficial', 'correlacaoSpearman', 'regressaoHedonicaLogLinear', 'suavizacaoHoltLinear', 'poderCompraSalarioMinimo', 'CONTRATOS_BATCH_COLAB', 'corrigir', 'deflacionar', 'fatorDeflator', 'juroReal', 'proporcaoWilson', 'taxaPor100mil']) expect(typeof (motor as Record<string, unknown>)[nome], nome).not.toBe('undefined');
  });
});

describe('rigor bibliográfico: JSDoc com Fórmula, Premissas e Referência', () => {
  const raiz = join(__dirname, '..');
  const arquivos = ['lib/math', 'lib/metodos'].flatMap(d => readdirSync(join(raiz, d)).filter(f => f.endsWith('.ts')).map(f => `${d}/${f}`));
  it('lista os arquivos esperados', () => {
    expect(arquivos).toEqual(expect.arrayContaining(['lib/math/distributions.ts', 'lib/math/regression.ts', 'lib/metodos/catalogo.ts', 'lib/metodos/correcao.ts', 'lib/metodos/mediana-estratificada.ts']));
  });
  const EXPORTA = /^export (?:async )?(?:function|const) ([A-Za-z0-9_]+)/gm;
  it.each(arquivos.filter(a => !a.endsWith('/index.ts') && !a.endsWith('/types.ts')))('%s: cabeçalho e cada export metodológico trazem as três etiquetas', arq => {
    const src = readFileSync(join(raiz, arq), 'utf8');
    const cabecalho = src.match(/^\s*\/\*\*[\s\S]*?\*\//)?.[0] ?? '';
    // cabeçalho de arquivos que são só reexport precisa das etiquetas; nos demais o rigor é por export.
    if (!/^export (async )?(function|const) /m.test(src)) for (const e of ['Fórmula:', 'Premissas:', 'Referência:']) expect(cabecalho, `${arq} cabeçalho ${e}`).toContain(e);
    for (const m of src.matchAll(EXPORTA)) {
      const antes = src.slice(0, m.index).trimEnd();
      expect(antes.endsWith('*/'), `${arq}: ${m[1]} sem JSDoc`).toBe(true);
      const bloco = antes.slice(antes.lastIndexOf('/**'));
      for (const e of ['Fórmula:', 'Premissas:', 'Referência:']) expect(bloco, `${arq}: ${m[1]} sem "${e}"`).toContain(e);
      expect(bloco, `${arq}: ${m[1]} sem nMinimo`).toMatch(/nMinimo/);
    }
  });
  it('os 5 arquivos legados de lib/metodos têm as etiquetas no cabeçalho ou na função', () => {
    for (const f of ['correcao', 'deflacao', 'juro-real', 'proporcao-wilson', 'taxa-por-100mil']) {
      const src = readFileSync(join(raiz, `lib/metodos/${f}.ts`), 'utf8');
      for (const e of ['Fórmula:', 'Premissas:', 'Referência:']) expect(src, `${f} ${e}`).toContain(e);
    }
  });
});
