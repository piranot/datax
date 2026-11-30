/**
 * Mínimos quadrados ordinários (MQO): regressão simples, múltipla e hedônica log-linear, via decomposição QR de Householder
 * (numericamente estável: não forma Z'Z). Convenção: `X[i][j]` = valor do preditor j na observação i (linhas = observações).
 */
import type { ResultadoMatematico } from '@/lib/math/types';
import { fSnedecorPValorSuperior, tStudentPValorBicaudal, tStudentQuantil } from '@/lib/math/distributions';

type Erro = 'amostra-insuficiente' | 'entrada-invalida' | 'variancia-nula' | 'colinearidade-perfeita';
const falha = (codigo: Erro, erro: string) => ({ ok: false as const, erro, codigo });

export type TipoErroPadrao = 'classico' | 'hc1';

export interface CoeficienteMqo {
  nome: string;
  estimativa: number;
  erroPadrao: number;
  erroPadraoClassico: number;
  erroPadraoHc1: number;
  estatisticaT: number;
  pValor: number;
  ic: { inferior: number; superior: number; nivel: number };
  /** Fator de inflação da variância; null para o intercepto, 1 quando há um único preditor. */
  vif: number | null;
}

export interface RegressaoMqoResultado {
  n: number;
  /** Número de preditores (sem o intercepto). */
  k: number;
  /** Número de parâmetros (k + 1 com intercepto). */
  p: number;
  glResiduais: number;
  incluirIntercepto: boolean;
  tipoErroPadrao: TipoErroPadrao;
  coeficientes: CoeficienteMqo[];
  rQuadrado: number;
  rQuadradoAjustado: number;
  fGlobal: number | null;
  pValorF: number | null;
  erroPadraoResidual: number;
  durbinWatson: number;
  residuos: number[];
  ajustados: number[];
  vedacaoR2: string;
}

const VEDACAO_R2 = 'R² mede a fração da variância de y explicada linearmente pelo modelo na amostra; não é probabilidade, confiança nem prova de causalidade, e cresce ao acrescentar preditores (use o R² ajustado).';

/** Decomposição QR de Householder de Z (n×p) aplicada também a y. Devolve R (p×p) e Qᵀy (p primeiras entradas). */
function qrHouseholder(Z: number[][], y: number[]): { R: number[][]; qty: number[] } {
  const n = Z.length, p = Z[0].length;
  const A = Z.map(l => [...l]);
  const b = [...y];
  for (let j = 0; j < p; j++) {
    let norma = 0;
    for (let i = j; i < n; i++) norma += A[i][j] * A[i][j];
    norma = Math.sqrt(norma);
    if (norma === 0) continue;
    const alfa = A[j][j] > 0 ? -norma : norma;
    const v = new Array<number>(n).fill(0);
    for (let i = j; i < n; i++) v[i] = A[i][j];
    v[j] -= alfa;
    let vv = 0;
    for (let i = j; i < n; i++) vv += v[i] * v[i];
    if (vv === 0) continue;
    for (let c = j; c < p; c++) {
      let d = 0;
      for (let i = j; i < n; i++) d += v[i] * A[i][c];
      const f = (2 * d) / vv;
      for (let i = j; i < n; i++) A[i][c] -= f * v[i];
    }
    let d = 0;
    for (let i = j; i < n; i++) d += v[i] * b[i];
    const f = (2 * d) / vv;
    for (let i = j; i < n; i++) b[i] -= f * v[i];
  }
  return { R: A.slice(0, p).map((l, i) => l.map((x, c) => (c >= i ? x : 0))), qty: b.slice(0, p) };
}

/** Resolve MQO por QR; null se posto deficiente. */
function mqoNucleo(Z: number[][], y: number[]): { beta: number[]; R: number[][]; residuos: number[]; ajustados: number[] } | null {
  const p = Z[0].length;
  const { R, qty } = qrHouseholder(Z, y);
  const maxDiag = Math.max(...R.map((l, i) => Math.abs(l[i])));
  if (!(maxDiag > 0) || R.some((l, i) => Math.abs(l[i]) <= 1e-10 * maxDiag)) return null;
  const beta = new Array<number>(p).fill(0);
  for (let i = p - 1; i >= 0; i--) {
    let s = qty[i];
    for (let c = i + 1; c < p; c++) s -= R[i][c] * beta[c];
    beta[i] = s / R[i][i];
  }
  const ajustados = Z.map(l => l.reduce((a, z, c) => a + z * beta[c], 0));
  return { beta, R, residuos: y.map((v, i) => v - ajustados[i]), ajustados };
}

/** Inversa de matriz triangular superior. */
function inversaTriangular(R: number[][]): number[][] {
  const p = R.length;
  const inv = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let c = 0; c < p; c++) {
    inv[c][c] = 1 / R[c][c];
    for (let i = c - 1; i >= 0; i--) {
      let s = 0;
      for (let m = i + 1; m <= c; m++) s += R[i][m] * inv[m][c];
      inv[i][c] = -s / R[i][i];
    }
  }
  return inv;
}

/** R² centrado de regredir `alvo` sobre `outros` com intercepto; null se colinear. */
function r2Auxiliar(alvo: number[], outros: number[][]): number | null {
  const Z = outros.map(l => [1, ...l]);
  const m = mqoNucleo(Z, alvo);
  if (!m) return null;
  const media = alvo.reduce((a, v) => a + v, 0) / alvo.length;
  const sst = alvo.reduce((a, v) => a + (v - media) ** 2, 0);
  if (!(sst > 0)) return null;
  return 1 - m.residuos.reduce((a, u) => a + u * u, 0) / sst;
}

/**
 * Regressão linear múltipla por MQO (QR de Householder) com erros-padrão clássicos e HC1 de White, Durbin–Watson e VIF.
 * Fórmula: y = Zβ + u, Z = QR, β̂ = R⁻¹Qᵀy; (ZᵀZ)⁻¹ = R⁻¹(R⁻¹)ᵀ; σ̂² = Σu²/(n−p); EP clássico_j = √(σ̂²·(ZᵀZ)⁻¹_jj); HC1_j = √((n/(n−p))·[(ZᵀZ)⁻¹(Σ u_i² z_i z_iᵀ)(ZᵀZ)⁻¹]_jj); R² = 1 − SQR/STC, R²aj = 1 − (1−R²)(n−1)/(n−p); F = ((STC−SQR)/k)/(SQR/(n−p)); DW = Σ(u_t−u_{t−1})²/Σu_t²; VIF_j = 1/(1−R²_j) da regressão de X_j nos demais preditores.
 * Premissas: nMinimo = p + 2 (exige n − p ≥ 2, p = parâmetros); variância de y positiva; rejeita NaN/Infinity, linhas de X com comprimento distinto de k e nomes de comprimento ≠ k; matriz de posto deficiente (|R_jj| ≤ 1e-10·max|R_ii|) → 'colinearidade-perfeita'; inferência t exige resíduos aproximadamente normais ou n grande e linearidade correta; HC1 mitiga heterocedasticidade mas não autocorrelação (veja Durbin–Watson, que pressupõe observações em ordem temporal e intercepto); outliers influentes não são removidos (inspecione resíduos); lacunas devem ser removidas por linha, nunca preenchidas com zero; sem intercepto R² é o não centrado e F é omitido. Vedação: R² ≠ probabilidade ou confiança; coeficiente ≠ efeito causal; não extrapolar fora do suporte dos dados.
 * Referência: Wooldridge, J. M. (2020), Introductory Econometrics: A Modern Approach, 7ª ed., Cengage; Greene, W. H. (2018), Econometric Analysis, 8ª ed., Pearson; White, H. (1980), A heteroskedasticity-consistent covariance matrix estimator, Econometrica 48(4):817–838, https://doi.org/10.2307/1912934; MacKinnon, J. G.; White, H. (1985), Journal of Econometrics 29(3):305–325, https://doi.org/10.1016/0304-4076(85)90158-7; Durbin, J.; Watson, G. S. (1950), Biometrika 37(3/4):409–428, https://doi.org/10.2307/2332391; Golub, G. H.; Van Loan, C. F. (2013), Matrix Computations, 4ª ed., Johns Hopkins University Press.
 */
export function regressaoMultiplaMqo(y: number[], X: number[][], opcoes?: { incluirIntercepto?: boolean; nivel?: number; nomesVariaveis?: string[]; errosPadrao?: 'classico' | 'hc1' }): ResultadoMatematico<RegressaoMqoResultado> {
  const incluirIntercepto = opcoes?.incluirIntercepto ?? true;
  const nivel = opcoes?.nivel ?? 0.95;
  const tipo: TipoErroPadrao = opcoes?.errosPadrao ?? 'classico';
  const n = y.length;
  if (!(nivel > 0 && nivel < 1)) return falha('entrada-invalida', 'O nível de confiança deve estar em (0, 1).');
  if (X.length !== n || n === 0) return falha('entrada-invalida', 'X deve ter uma linha por observação de y.');
  const k = X[0].length;
  if (k < 1 || X.some(l => l.length !== k)) return falha('entrada-invalida', 'Todas as linhas de X devem ter o mesmo número (≥ 1) de preditores.');
  if (!y.every(Number.isFinite) || !X.every(l => l.every(Number.isFinite))) return falha('entrada-invalida', 'Valores devem ser finitos (NaN/Infinity/lacuna rejeitados; lacuna não vira zero).');
  if (opcoes?.nomesVariaveis && opcoes.nomesVariaveis.length !== k) return falha('entrada-invalida', 'nomesVariaveis deve ter um nome por preditor.');
  const p = k + (incluirIntercepto ? 1 : 0);
  const gl = n - p;
  if (gl < 2) return falha('amostra-insuficiente', `Amostra insuficiente: n − p = ${gl} < 2 (n = ${n}, p = ${p}).`);
  const mediaY = y.reduce((a, v) => a + v, 0) / n;
  const stc = y.reduce((a, v) => a + (v - mediaY) ** 2, 0);
  if (!(stc > 0)) return falha('variancia-nula', 'Variância de y é zero: regressão indefinida.');

  const Z = X.map(l => (incluirIntercepto ? [1, ...l] : [...l]));
  const m = mqoNucleo(Z, y);
  if (!m) return falha('colinearidade-perfeita', 'Matriz de preditores com posto deficiente (colinearidade perfeita).');
  const { beta, R, residuos, ajustados } = m;
  const sqr = residuos.reduce((a, u) => a + u * u, 0);
  const sigma2 = sqr / gl;
  const Rinv = inversaTriangular(R);
  const inv = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => { let s = 0; for (let c = Math.max(i, j); c < p; c++) s += Rinv[i][c] * Rinv[j][c]; return s; }));

  // HC1: (ZᵀZ)⁻¹ M (ZᵀZ)⁻¹, M = Σ u_i² z_i z_iᵀ
  const M = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < n; i++) { const u2 = residuos[i] ** 2; for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) M[a][b] += u2 * Z[i][a] * Z[i][b]; }
  const fator = n / gl;
  const epClassico = beta.map((_, j) => Math.sqrt(sigma2 * inv[j][j]));
  const epHc1 = beta.map((_, j) => {
    let s = 0;
    for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) s += inv[j][a] * M[a][b] * inv[b][j];
    return Math.sqrt(Math.max(0, fator * s));
  });

  const tCrit = tStudentQuantil((1 + nivel) / 2, gl);
  const nomes = [...(incluirIntercepto ? ['(Intercepto)'] : []), ...(opcoes?.nomesVariaveis ?? X[0].map((_, j) => `x${j + 1}`))];
  const deslocamento = incluirIntercepto ? 1 : 0;
  const vifs: Array<number | null> = Array.from({ length: p }, () => null);
  for (let j = 0; j < k; j++) {
    if (k === 1) { vifs[j + deslocamento] = 1; continue; }
    const r2 = r2Auxiliar(X.map(l => l[j]), X.map(l => l.filter((_, c) => c !== j)));
    vifs[j + deslocamento] = r2 === null || r2 >= 1 - 1e-15 ? Number.POSITIVE_INFINITY : 1 / (1 - r2);
  }
  const coeficientes: CoeficienteMqo[] = beta.map((est, j) => {
    const ep = tipo === 'hc1' ? epHc1[j] : epClassico[j];
    const t = ep === 0 ? (est === 0 ? 0 : est > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY) : est / ep;
    return { nome: nomes[j], estimativa: est, erroPadrao: ep, erroPadraoClassico: epClassico[j], erroPadraoHc1: epHc1[j], estatisticaT: t, pValor: ep === 0 ? (est === 0 ? 1 : 0) : tStudentPValorBicaudal(t, gl), ic: { inferior: est - tCrit * ep, superior: est + tCrit * ep, nivel }, vif: vifs[j] };
  });

  const sqt = incluirIntercepto ? stc : y.reduce((a, v) => a + v * v, 0);
  const r2 = 1 - sqr / sqt;
  const r2aj = incluirIntercepto ? 1 - ((1 - r2) * (n - 1)) / gl : 1 - ((1 - r2) * n) / gl;
  let fGlobal: number | null = null, pValorF: number | null = null;
  if (incluirIntercepto) {
    fGlobal = sqr === 0 ? Number.POSITIVE_INFINITY : (stc - sqr) / k / (sqr / gl);
    pValorF = fSnedecorPValorSuperior(fGlobal, k, gl);
  }
  let dw = 0;
  for (let i = 1; i < n; i++) dw += (residuos[i] - residuos[i - 1]) ** 2;
  const durbinWatson = sqr === 0 ? Number.NaN : dw / sqr;
  const avisos: string[] = [];
  if (!incluirIntercepto) avisos.push('Sem intercepto: R² não centrado e F global omitido.');
  if (coeficientes.some(c => c.vif !== null && c.vif > 10)) avisos.push('VIF > 10: multicolinearidade forte; os coeficientes individuais são instáveis.');
  if (sqr === 0) avisos.push('Ajuste perfeito (resíduos nulos): erros-padrão nulos e Durbin–Watson indefinido.');
  return { ok: true, dados: { n, k, p, glResiduais: gl, incluirIntercepto, tipoErroPadrao: tipo, coeficientes, rQuadrado: r2, rQuadradoAjustado: r2aj, fGlobal, pValorF, erroPadraoResidual: Math.sqrt(sigma2), durbinWatson, residuos, ajustados, vedacaoR2: VEDACAO_R2 }, metodoId: 'regressao-mqo', avisos };
}

/**
 * Regressão linear simples y = β₀ + β₁x + u (wrapper tipado de `regressaoMultiplaMqo` com k = 1).
 * Fórmula: β̂₁ = Σ(x−x̄)(y−ȳ) ÷ Σ(x−x̄)²; β̂₀ = ȳ − β̂₁x̄; EP(β̂₁) = √(σ̂² ÷ Σ(x−x̄)²), σ̂² = Σu²/(n−2); HC1 de White opcional.
 * Premissas: nMinimo = 4 (n − 2 ≥ 2); variância de x e de y positivas (x constante → 'colinearidade-perfeita' com o intercepto); rejeita NaN/Infinity e comprimentos diferentes; outliers não são removidos; lacunas removidas em pares, nunca viram zero; VIF = 1 (um só preditor). Vedação: R² ≠ probabilidade ou confiança; inclinação ≠ efeito causal.
 * Referência: Wooldridge, J. M. (2020), Introductory Econometrics, 7ª ed., Cengage, cap. 2; Greene, W. H. (2018), Econometric Analysis, 8ª ed., Pearson; White, H. (1980), Econometrica 48(4):817–838, https://doi.org/10.2307/1912934; Golub & Van Loan (2013), Matrix Computations, 4ª ed.
 */
export function regressaoLinearSimples(x: number[], y: number[], opcoes?: { nivel?: number; errosPadrao?: 'classico' | 'hc1' }): ResultadoMatematico<Omit<RegressaoMqoResultado, 'coeficientes'> & { intercepto: CoeficienteMqo; inclinacao: CoeficienteMqo }> {
  if (x.length !== y.length) return falha('entrada-invalida', 'Os vetores x e y devem ter o mesmo comprimento.');
  const r = regressaoMultiplaMqo(y, x.map(v => [v]), { ...opcoes, nomesVariaveis: ['x'] });
  if (!r.ok) return r;
  const { coeficientes, ...resto } = r.dados;
  return { ok: true, dados: { ...resto, intercepto: coeficientes[0], inclinacao: coeficientes[1] }, metodoId: 'regressao-mqo', avisos: r.avisos };
}

export type CoeficienteHedonico = CoeficienteMqo & { efeitoPercentualExatoPct: number | null };

/**
 * Regressão hedônica log-linear: ln(P) = β₀ + Σ β_k·X_k + e, com efeito percentual exato de Halvorsen–Palmquist.
 * Fórmula: MQO sobre ln P; efeito percentual exato do atributo k (para dummy 0→1 ou aumento de uma unidade) = 100·(e^{β_k} − 1); o preço implícito aproximado 100·β_k só vale para β pequeno.
 * Premissas: nMinimo = p + 2 (n − p ≥ 2); exige preços > 0 finitos (zero/negativo/lacuna → 'entrada-invalida', nunca log de zero); X em linhas = observações; colinearidade perfeita rejeitada; outliers de preço não são removidos (use `filtrarOutliersMad` explicitamente); resíduos de ln P aproximadamente normais para IC/p-valor; o efeito é sobre a mediana condicional (e^{μ}) — retransformar a média exige correção por σ²/2 (não aplicada). Vedação: preço implícito é associação hedônica, não causa nem valor de um imóvel específico; R² ≠ probabilidade ou confiança; não extrapolar.
 * Referência: Rosen, S. (1974), Hedonic Prices and Implicit Markets, Journal of Political Economy 82(1):34–55, https://doi.org/10.1086/260169; Halvorsen, R.; Palmquist, R. (1980), The interpretation of dummy variables in semilogarithmic equations, American Economic Review 70(3):474–475, https://www.jstor.org/stable/1805243; Eurostat et al. (2013), Handbook on Residential Property Prices Indices, Cap. 5, https://doi.org/10.2785/34007.
 */
export function regressaoHedonicaLogLinear(precos: number[], atributos: number[][], opcoes?: { nivel?: number; nomesAtributos?: string[]; errosPadrao?: 'classico' | 'hc1' }): ResultadoMatematico<Omit<RegressaoMqoResultado, 'coeficientes'> & { coeficientes: CoeficienteHedonico[] }> {
  if (!precos.every(p => Number.isFinite(p) && p > 0)) return falha('entrada-invalida', 'Preços devem ser finitos e estritamente positivos (ln P exige P > 0).');
  const r = regressaoMultiplaMqo(precos.map(Math.log), atributos, { nivel: opcoes?.nivel, errosPadrao: opcoes?.errosPadrao, nomesVariaveis: opcoes?.nomesAtributos });
  if (!r.ok) return r;
  const coeficientes = r.dados.coeficientes.map((c, j) => ({ ...c, efeitoPercentualExatoPct: r.dados.incluirIntercepto && j === 0 ? null : 100 * (Math.exp(c.estimativa) - 1) }));
  return { ok: true, dados: { ...r.dados, coeficientes }, metodoId: 'regressao-hedonica', avisos: r.avisos };
}
