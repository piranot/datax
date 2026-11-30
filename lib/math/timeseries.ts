/** Séries temporais clássicas: média móvel centrada, decomposição sazonal, ACF/Ljung–Box, suavização de Holt e CAGR. Posição 0 = primeira observação; lacuna nunca vira zero. */
import type { ResultadoMatematico } from '@/lib/math/types';
import { normalPadraoQuantil, quiQuadradoPValorSuperior } from '@/lib/math/distributions';

const falha = (codigo: 'amostra-insuficiente' | 'entrada-invalida' | 'variancia-nula' | 'dominio-invalido', erro: string) => ({ ok: false as const, erro, codigo });
const finitos = (v: number[]) => v.every(x => typeof x === 'number' && Number.isFinite(x));

function mmCentrada(v: number[], m: number): Array<number | null> {
  const n = v.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (m % 2 === 1) {
    const k = (m - 1) / 2;
    for (let i = k; i < n - k; i++) { let s = 0; for (let j = i - k; j <= i + k; j++) s += v[j]; out[i] = s / m; }
  } else {
    const k = m / 2;
    for (let i = k; i < n - k; i++) { let s = 0.5 * (v[i - k] + v[i + k]); for (let j = i - k + 1; j <= i + k - 1; j++) s += v[j]; out[i] = s / m; }
  }
  return out;
}

/**
 * Média móvel centrada: simétrica para período ímpar e 2×m (centrada) para período par.
 * Fórmula: ímpar m = 2k+1: T_t = (1/m)·Σ_{j=−k}^{k} y_{t+j}; par m = 2k: T_t = (1/m)·[½y_{t−k} + y_{t−k+1} + … + y_{t+k−1} + ½y_{t+k}]. Extremos sem janela completa = null.
 * Premissas: nMinimo = período (ímpar) ou período + 1 (par), para ao menos um ponto calculado; período inteiro ≥ 1; rejeita NaN/Infinity; pontas ficam null (lacuna nunca vira zero); não remove outliers (média móvel é sensível a eles). Vedação: suavização é descritiva — não projeta nem identifica causa da tendência.
 * Referência: Hyndman, R. J.; Athanasopoulos, G. (2021), Forecasting: Principles and Practice, 3ª ed., §3.3 (Moving averages), OTexts, https://otexts.com/fpp3/moving-averages.html.
 */
export function mediaMovelCentrada(valores: number[], periodo: number): ResultadoMatematico<{ valores: Array<number | null>; periodo: number }> {
  if (!finitos(valores)) return falha('entrada-invalida', 'Valores devem ser finitos (lacuna não vira zero).');
  if (!Number.isInteger(periodo) || periodo < 1) return falha('entrada-invalida', 'O período deve ser um inteiro ≥ 1.');
  const minimo = periodo % 2 === 0 ? periodo + 1 : periodo;
  if (valores.length < minimo) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${valores.length} < ${minimo}.`);
  return { ok: true, dados: { valores: mmCentrada(valores, periodo), periodo }, metodoId: 'media-movel-centrada', avisos: [] };
}

/**
 * Decomposição sazonal clássica (aditiva ou multiplicativa) por médias móveis centradas.
 * Fórmula: aditivo y_t = T_t + S_t + R_t; multiplicativo y_t = T_t × S_t × R_t; T = média móvel centrada de ordem m; índice sazonal bruto da posição j = média de (y − T) (ou y/T) nas posições ≡ j (mod m); normalização: aditivo Σ S_j = 0 (média 0); multiplicativo média aritmética dos m índices = 1; dessazonalizada = y − S (ou y ÷ S); R = y − T − S (ou y ÷ (T·S)).
 * Premissas: nMinimo = 2·período; período inteiro ≥ 2; rejeita NaN/Infinity; no modo multiplicativo exige y > 0; extremos sem tendência ficam null em `tendencia` e `residuo` (nunca zero); sazonalidade constante no tempo; sensível a outliers; não é X-13ARIMA-SEATS (sem ARIMA nem efeito calendário). Vedação: descrição da sazonalidade, não previsão nem causa; sem ajuste de dias úteis/Páscoa não substituir séries oficiais dessazonalizadas.
 * Referência: Persons, W. M. (1919), Indices of Business Conditions, Review of Economics and Statistics 1(1):5–107, Harvard University; Hyndman, R. J.; Athanasopoulos, G. (2021), Forecasting: Principles and Practice, 3ª ed., §3.4 (Classical decomposition), OTexts, https://otexts.com/fpp3/classical-decomposition.html.
 */
export function decomposicaoSazonalClassica(valores: number[], periodo: number, modo: 'aditivo' | 'multiplicativo' = 'aditivo'): ResultadoMatematico<{ modo: 'aditivo' | 'multiplicativo'; periodo: number; tendencia: Array<number | null>; sazonal: number[]; dessazonalizada: number[]; residuo: Array<number | null>; indicesSazonais: number[] }> {
  if (!finitos(valores)) return falha('entrada-invalida', 'Valores devem ser finitos (lacuna não vira zero).');
  if (!Number.isInteger(periodo) || periodo < 2) return falha('entrada-invalida', 'O período deve ser um inteiro ≥ 2.');
  if (modo !== 'aditivo' && modo !== 'multiplicativo') return falha('entrada-invalida', 'Modo deve ser "aditivo" ou "multiplicativo".');
  const n = valores.length;
  if (n < 2 * periodo) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${n} < 2·período = ${2 * periodo}.`);
  const mult = modo === 'multiplicativo';
  if (mult && valores.some(v => v <= 0)) return falha('dominio-invalido', 'O modo multiplicativo exige valores estritamente positivos.');
  const tendencia = mmCentrada(valores, periodo);
  const soma = new Array<number>(periodo).fill(0), cont = new Array<number>(periodo).fill(0);
  valores.forEach((v, i) => { const t = tendencia[i]; if (t === null) return; soma[i % periodo] += mult ? v / t : v - t; cont[i % periodo]++; });
  if (cont.some(c => c === 0) || (mult && tendencia.some(t => t !== null && t <= 0))) return falha('amostra-insuficiente', 'Tendência indisponível para alguma posição sazonal.');
  const brutos = soma.map((s, j) => s / cont[j]);
  const mediaB = brutos.reduce((a, b) => a + b, 0) / periodo;
  const indicesSazonais = brutos.map(b => (mult ? b / mediaB : b - mediaB));
  const sazonal = valores.map((_, i) => indicesSazonais[i % periodo]);
  return {
    ok: true, metodoId: 'decomposicao-sazonal-classica', avisos: [],
    dados: {
      modo, periodo, tendencia, sazonal, indicesSazonais,
      dessazonalizada: valores.map((v, i) => (mult ? v / sazonal[i] : v - sazonal[i])),
      residuo: valores.map((v, i) => { const t = tendencia[i]; return t === null ? null : mult ? v / (t * sazonal[i]) : v - t - sazonal[i]; }),
    },
  };
}

/**
 * Função de autocorrelação amostral (ACF) com banda de Bartlett e estatística Q de Ljung–Box.
 * Fórmula: r_k = Σ_{t=k+1}^{n}(y_t−ȳ)(y_{t−k}−ȳ) ÷ Σ_{t=1}^{n}(y_t−ȳ)²; banda de Bartlett 95 % = 1,959964/√n (ruído branco); Q = n(n+2)·Σ_{k=1}^{h} r_k²/(n−k) ~ χ²(h) sob H₀ (ruído branco), p = P(χ²_h ≥ Q).
 * Premissas: nMinimo = max(4, maxLag + 2); maxLag inteiro ≥ 1; rejeita NaN/Infinity e variância zero ('variancia-nula'); série estacionária e igualmente espaçada (tendência e sazonalidade inflam a ACF — remova-as antes); gl = maxLag sem desconto de parâmetros ARMA (use sobre a série, não sobre resíduos de modelo ajustado sem corrigir os gl); lacunas não são preenchidas com zero. Vedação: autocorrelação ≠ causalidade; p-valor não é a probabilidade de a série ser ruído branco.
 * Referência: Ljung, G. M.; Box, G. E. P. (1978), On a measure of lack of fit in time series models, Biometrika 65(2):297–303, https://doi.org/10.1093/biomet/65.2.297; Box, G. E. P.; Jenkins, G. M.; Reinsel, G. C.; Ljung, G. M. (2015), Time Series Analysis: Forecasting and Control, 5ª ed., Wiley.
 */
export function autocorrelacaoAcf(valores: number[], maxLag: number): ResultadoMatematico<{ n: number; acf: Array<{ lag: number; r: number; significativoBartlett: boolean }>; bandaBartlett95: number; ljungBoxQ: number; ljungBoxGl: number; ljungBoxPValor: number }> {
  if (!finitos(valores)) return falha('entrada-invalida', 'Valores devem ser finitos (lacuna não vira zero).');
  if (!Number.isInteger(maxLag) || maxLag < 1) return falha('entrada-invalida', 'maxLag deve ser um inteiro ≥ 1.');
  const n = valores.length, minimo = Math.max(4, maxLag + 2);
  if (n < minimo) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${n} < ${minimo}.`);
  const m = valores.reduce((a, v) => a + v, 0) / n;
  const c0 = valores.reduce((a, v) => a + (v - m) ** 2, 0);
  if (!(c0 > 0)) return falha('variancia-nula', 'Variância zero: autocorrelação indefinida.');
  const banda = 1.959963984540054 / Math.sqrt(n);
  const acf: Array<{ lag: number; r: number; significativoBartlett: boolean }> = [];
  let q = 0;
  for (let k = 1; k <= maxLag; k++) {
    let s = 0;
    for (let t = k; t < n; t++) s += (valores[t] - m) * (valores[t - k] - m);
    const r = s / c0;
    acf.push({ lag: k, r, significativoBartlett: Math.abs(r) > banda });
    q += (r * r) / (n - k);
  }
  q *= n * (n + 2);
  return { ok: true, dados: { n, acf, bandaBartlett95: banda, ljungBoxQ: q, ljungBoxGl: maxLag, ljungBoxPValor: quiQuadradoPValorSuperior(q, maxLag) }, metodoId: 'autocorrelacao-acf', avisos: [] };
}

function holtPasso(v: number[], alfa: number, beta: number) {
  let nivel = v[0], tend = v[1] - v[0], sse = 0;
  const ajustados = [v[0]];
  for (let t = 1; t < v.length; t++) {
    const prev = nivel + tend;
    ajustados.push(prev);
    sse += (v[t] - prev) ** 2;
    const novo = alfa * v[t] + (1 - alfa) * prev;
    tend = beta * (novo - nivel) + (1 - beta) * tend;
    nivel = novo;
  }
  return { nivel, tend, sse, ajustados };
}

/**
 * Suavização exponencial linear de Holt com previsões e intervalos crescentes.
 * Fórmula: ℓ_t = α·y_t + (1−α)(ℓ_{t−1} + b_{t−1}); b_t = β(ℓ_t − ℓ_{t−1}) + (1−β)b_{t−1}; ŷ_{t+h|t} = ℓ_t + h·b_t; ℓ₀ = y₁, b₀ = y₂ − y₁; σ̂² = SQE/(n−3); IC = ŷ ± z·σ̂·√(1 + Σ_{j=1}^{h−1} α²(1+jβ)²). Se α/β omitidos: busca determinística em grade [0,05 .. 0,95] (passo 0,01) minimizando SQE, com desempate pela primeira combinação.
 * Premissas: nMinimo = 5; α, β ∈ (0, 1]; horizonte inteiro ≥ 1 (padrão 6); nível de confiança em (0, 1) (padrão 0,95); rejeita NaN/Infinity; ajustados[0] = y₀ (inicialização, resíduo 0); resíduos normais e independentes assumidos para o IC; sensível a outliers; lacunas não são preenchidas com zero; sem sazonalidade (dessazonalize antes). Vedação: previsão é projeção condicional ao modelo, não promessa; o IC não cobre incerteza de especificação; extrapolação de tendência linear não implica causa.
 * Referência: Holt, C. C. (1957/2004), Forecasting seasonals and trends by exponentially weighted moving averages, International Journal of Forecasting 20(1):5–10, https://doi.org/10.1016/j.ijforecast.2003.09.015; Hyndman, R. J.; Koehler, A. B.; Ord, J. K.; Snyder, R. D. (2008), Forecasting with Exponential Smoothing: The State Space Approach, Springer, https://doi.org/10.1007/978-3-540-71918-2.
 */
export function suavizacaoHoltLinear(valores: number[], opcoes?: { alfa?: number; beta?: number; horizonte?: number; nivelConfianca?: number }): ResultadoMatematico<{ alfa: number; beta: number; nivelFinal: number; tendenciaFinal: number; ajustados: number[]; residuos: number[]; sigmaResidual: number; previsoes: Array<{ horizonte: number; pontual: number; inferior: number; superior: number }> }> {
  const horizonte = opcoes?.horizonte ?? 6, nc = opcoes?.nivelConfianca ?? 0.95;
  if (!finitos(valores)) return falha('entrada-invalida', 'Valores devem ser finitos (lacuna não vira zero).');
  if (!Number.isInteger(horizonte) || horizonte < 1 || !(nc > 0 && nc < 1)) return falha('entrada-invalida', 'Horizonte inteiro ≥ 1 e nível de confiança em (0, 1) são obrigatórios.');
  for (const [nome, v] of [['alfa', opcoes?.alfa], ['beta', opcoes?.beta]] as const) if (v !== undefined && !(v > 0 && v <= 1)) return falha('entrada-invalida', `${nome} deve estar em (0, 1].`);
  const n = valores.length;
  if (n < 5) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${n} < 5.`);
  const grade: number[] = [];
  for (let i = 5; i <= 95; i++) grade.push(i / 100);
  const alfas = opcoes?.alfa !== undefined ? [opcoes.alfa] : grade, betas = opcoes?.beta !== undefined ? [opcoes.beta] : grade;
  let melhor: { alfa: number; beta: number; sse: number } | null = null;
  for (const a of alfas) for (const b of betas) { const { sse } = holtPasso(valores, a, b); if (melhor === null || sse < melhor.sse - 1e-12) melhor = { alfa: a, beta: b, sse }; }
  const { alfa, beta } = melhor!;
  const f = holtPasso(valores, alfa, beta);
  const sigma = Math.sqrt(f.sse / (n - 3));
  const z = normalPadraoQuantil((1 + nc) / 2);
  const previsoes = Array.from({ length: horizonte }, (_, i) => {
    const h = i + 1;
    let v = 1;
    for (let j = 1; j < h; j++) v += (alfa * (1 + j * beta)) ** 2;
    const pontual = f.nivel + h * f.tend, meia = z * sigma * Math.sqrt(v);
    return { horizonte: h, pontual, inferior: pontual - meia, superior: pontual + meia };
  });
  return { ok: true, dados: { alfa, beta, nivelFinal: f.nivel, tendenciaFinal: f.tend, ajustados: f.ajustados, residuos: valores.map((v, i) => v - f.ajustados[i]), sigmaResidual: sigma, previsoes }, metodoId: 'suavizacao-holt', avisos: ['Projeção condicional ao modelo linear de Holt; o intervalo não cobre incerteza de especificação.'] };
}

/**
 * Taxa composta de crescimento (CAGR).
 * Fórmula: CAGR = (V_T ÷ V_0)^(1/T) − 1.
 * Premissas: nMinimo = 2 pontos (valor inicial e final; T > 0 períodos); exige V_0 > 0, V_T > 0 e T > 0 finitos (zero, negativo ou lacuna → erro, nunca tratados como zero); ignora a trajetória intermediária e outliers nos extremos; T na mesma unidade da taxa desejada. Vedação: CAGR é média geométrica descritiva, não crescimento esperado nem causal; sensível às datas escolhidas.
 * Referência: OIT/FMI/OCDE/Eurostat/ONU/Banco Mundial (2020), Consumer Price Index Manual: Concepts and Methods, Cap. 6 (média geométrica), https://www.imf.org/en/Data/Statistics/cpi-manual; IBGE (2023), Manual de Contas Nacionais (taxas de variação), https://www.ibge.gov.br/estatisticas/economicas/contas-nacionais.html.
 */
export function taxaCrescimentoComposta(valorInicial: number, valorFinal: number, periodos: number): ResultadoMatematico<{ cagr: number; cagrPct: number; periodos: number }> {
  if (![valorInicial, valorFinal, periodos].every(Number.isFinite)) return falha('entrada-invalida', 'Entradas devem ser finitas.');
  if (!(valorInicial > 0) || !(valorFinal > 0) || !(periodos > 0)) return falha('dominio-invalido', 'Valores inicial e final e períodos devem ser positivos.');
  const cagr = (valorFinal / valorInicial) ** (1 / periodos) - 1;
  return { ok: true, dados: { cagr, cagrPct: cagr * 100, periodos }, metodoId: 'taxa-crescimento-composta', avisos: [] };
}
