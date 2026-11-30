/**
 * Funções especiais e distribuições exatas, sem dependências externas.
 * Todas devolvem `NaN` fora do domínio (nunca lançam); os chamadores em `lib/math` validam o domínio antes e convertem em `ResultadoMatematico`.
 */

const COEF_LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
const EPS = 1e-14;
const TINY = 1e-300;
const MAX_ITER = 10_000;

/**
 * Logaritmo da função gama, ln Γ(z), pela aproximação de Lanczos (g = 7, n = 9).
 * Fórmula: Γ(z+1) = √(2π) · (z+g+½)^(z+½) · e^−(z+g+½) · [c₀ + Σ_{i=1}^{8} c_i/(z+i)]; para z < ½ usa-se a reflexão ln Γ(z) = ln(π/|sin πz|) − ln Γ(1−z).
 * Premissas: nMinimo = não se aplica (função escalar); z real, z > 0 (z ≤ 0 inteiro → +∞, não-finito → NaN); sem outliers, empates ou lacunas; erro relativo ≈ 1e-15. Vedação: não usar para argumentos complexos.
 * Referência: Press, W. H.; Teukolsky, S. A.; Vetterling, W. T.; Flannery, B. P. (2007), Numerical Recipes: The Art of Scientific Computing, 3ª ed., §6.1, Cambridge University Press, http://numerical.recipes/.
 */
export function lnGamma(z: number): number {
  if (!Number.isFinite(z)) return Number.NaN;
  if (z < 0.5) {
    const s = Math.sin(Math.PI * z);
    if (s === 0) return Number.POSITIVE_INFINITY;
    return Math.log(Math.PI / Math.abs(s)) - lnGamma(1 - z);
  }
  const x = z - 1;
  let a = COEF_LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += COEF_LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Fração contínua da beta incompleta (Lentz modificado), Numerical Recipes `betacf`. */
function fracaoContinuaBeta(x: number, a: number, b: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_ITER; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/**
 * Função beta incompleta regularizada I_x(a, b).
 * Fórmula: I_x(a,b) = B(x;a,b)/B(a,b) = x^a (1−x)^b / (a·B(a,b)) · 1/(1+ d₁/(1+ d₂/(1+…))) (fração contínua de Lentz, tolerância 1e-14); para x > (a+1)/(a+b+2) usa-se a simetria I_x(a,b) = 1 − I_{1−x}(b,a).
 * Premissas: nMinimo = não se aplica; domínio 0 ≤ x ≤ 1, a > 0, b > 0 (fora → NaN); sem outliers ou lacunas (NaN nunca vira 0); precisão ≈ 1e-14. Vedação: o valor é uma probabilidade acumulada da beta, não um p-valor por si só.
 * Referência: Abramowitz, M.; Stegun, I. A. (1964), Handbook of Mathematical Functions, §26.5.8, National Bureau of Standards (Applied Mathematics Series 55), https://personal.math.ubc.ca/~cbm/aands/; Press et al. (2007), Numerical Recipes, 3ª ed., §6.4.
 */
export function betaIncompletaRegularizada(x: number, a: number, b: number): number {
  if (!(x >= 0 && x <= 1) || !(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  if (x === 0) return 0;
  if (x === 1) return 1;
  const lnBt = lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log1p(-x);
  const bt = Math.exp(lnBt);
  if (x < (a + 1) / (a + b + 2)) return (bt * fracaoContinuaBeta(x, a, b)) / a;
  return 1 - (bt * fracaoContinuaBeta(1 - x, b, a)) / b;
}

/** ln(x^a e^-x / Γ(a)) usado pelas duas séries da gama incompleta. */
function lnPrefatorGama(a: number, x: number): number {
  return a * Math.log(x) - x - lnGamma(a);
}

function serieGamaP(a: number, x: number): number {
  let ap = a, soma = 1 / a, del = soma;
  for (let n = 0; n < MAX_ITER; n++) {
    ap += 1; del *= x / ap; soma += del;
    if (Math.abs(del) < Math.abs(soma) * EPS) break;
  }
  return soma * Math.exp(lnPrefatorGama(a, x));
}

function fracaoContinuaGamaQ(a: number, x: number): number {
  let b = x + 1 - a;
  let c = 1 / TINY;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= MAX_ITER; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < TINY) d = TINY;
    c = b + an / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h * Math.exp(lnPrefatorGama(a, x));
}

/**
 * Função gama incompleta regularizada inferior P(a, x) = γ(a, x)/Γ(a).
 * Fórmula: P(a,x) = e^−x x^a Σ_{n≥0} x^n / Γ(a+n+1) para x < a+1 (série); para x ≥ a+1, P = 1 − Q(a,x) com Q pela fração contínua de Lentz.
 * Premissas: nMinimo = não se aplica; domínio a > 0, x ≥ 0 (fora → NaN); sem outliers ou lacunas; precisão ≈ 1e-14. Vedação: P é função de distribuição acumulada da gama, não probabilidade de hipótese.
 * Referência: Abramowitz, M.; Stegun, I. A. (1964), Handbook of Mathematical Functions, §6.5.29–6.5.31, National Bureau of Standards, https://personal.math.ubc.ca/~cbm/aands/.
 */
export function gamaIncompletaRegularizadaP(a: number, x: number): number {
  if (!(a > 0) || !(x >= 0) || !Number.isFinite(a) || Number.isNaN(x)) return Number.NaN;
  if (x === 0) return 0;
  if (x === Number.POSITIVE_INFINITY) return 1;
  return x < a + 1 ? serieGamaP(a, x) : 1 - fracaoContinuaGamaQ(a, x);
}

/**
 * Função gama incompleta regularizada superior Q(a, x) = 1 − P(a, x) = Γ(a, x)/Γ(a).
 * Fórmula: Q(a,x) = 1 − P(a,x) para x < a+1 (série); Q(a,x) = e^−x x^a / Γ(a) · 1/(x+1−a− 1·(1−a)/(x+3−a− 2·(2−a)/(x+5−a−…))) para x ≥ a+1 (fração contínua de Lentz), sem cancelamento na cauda.
 * Premissas: nMinimo = não se aplica; domínio a > 0, x ≥ 0 (fora → NaN); sem outliers ou lacunas; precisão ≈ 1e-14 inclusive nas caudas. Vedação: Q é cauda da gama; como p-valor só vale sob as hipóteses do teste que a usa.
 * Referência: Abramowitz, M.; Stegun, I. A. (1964), Handbook of Mathematical Functions, §6.5.29–6.5.31, National Bureau of Standards, https://personal.math.ubc.ca/~cbm/aands/.
 */
export function gamaIncompletaRegularizadaQ(a: number, x: number): number {
  if (!(a > 0) || !(x >= 0) || !Number.isFinite(a) || Number.isNaN(x)) return Number.NaN;
  if (x === 0) return 1;
  if (x === Number.POSITIVE_INFINITY) return 0;
  return x < a + 1 ? 1 - serieGamaP(a, x) : fracaoContinuaGamaQ(a, x);
}

/**
 * Função de distribuição acumulada da normal padrão Φ(z).
 * Fórmula: Φ(z) = ½ · (1 + sgn(z) · P(½, z²/2)), com P a gama incompleta regularizada inferior; na cauda z < 0 calcula-se ½ · Q(½, z²/2), algebricamente idêntica e sem cancelamento.
 * Premissas: nMinimo = não se aplica; z real (NaN → NaN; ±∞ → 0 ou 1); sem outliers ou lacunas; precisão ≈ 1e-15. Vedação: Φ(z) é probabilidade sob normalidade assumida, não evidência de que os dados sejam normais.
 * Referência: Abramowitz, M.; Stegun, I. A. (1964), Handbook of Mathematical Functions, §26.2 e §6.5, National Bureau of Standards, https://personal.math.ubc.ca/~cbm/aands/.
 */
export function normalPadraoCdf(z: number): number {
  if (Number.isNaN(z)) return Number.NaN;
  if (z === 0) return 0.5;
  const q = gamaIncompletaRegularizadaQ(0.5, (z * z) / 2);
  return z < 0 ? 0.5 * q : 1 - 0.5 * q;
}

/**
 * Quantil (inversa da CDF) da normal padrão.
 * Fórmula: aproximação racional de Acklam (erro relativo < 1.15e-9) seguida de um passo de Halley: x ← x − u/(1 + x·u/2), u = (Φ(x) − p)·√(2π)·e^{x²/2}; precisão final < 1e-12.
 * Premissas: nMinimo = não se aplica; 0 < p < 1 (p = 0 → −∞, p = 1 → +∞, fora disso ou NaN → NaN); sem outliers ou lacunas. Vedação: quantil sob normalidade assumida; não implica que os dados sejam normais.
 * Referência: Acklam, P. J. (2003), An algorithm for computing the inverse normal cumulative distribution function, https://web.archive.org/web/20151030215612/http://home.online.no/~pjacklam/notes/invnorm/; Halley refinement em Press et al. (2007), Numerical Recipes, 3ª ed., §6.14.
 */
export function normalPadraoQuantil(p: number): number {
  if (!(p >= 0 && p <= 1)) return Number.NaN;
  if (p === 0) return Number.NEGATIVE_INFINITY;
  if (p === 1) return Number.POSITIVE_INFINITY;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pLow = 0.02425;
  let x: number;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pLow) {
    const q = p - 0.5, r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normalPadraoCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** Cauda superior unilateral da t de Student para t ≥ 0: P(T > t). */
function caudaT(t: number, gl: number): number {
  return 0.5 * betaIncompletaRegularizada(gl / (gl + t * t), gl / 2, 0.5);
}

/**
 * Função de distribuição acumulada da t de Student.
 * Fórmula: F(t) = 1 − ½·I_x(ν/2, ½) para t ≥ 0 e ½·I_x(ν/2, ½) para t < 0, com x = ν/(ν + t²) e ν = gl.
 * Premissas: nMinimo = não se aplica; gl > 0 (real); t finito (±∞ → 0 ou 1; NaN → NaN); sem outliers ou lacunas. Vedação: F(t) é probabilidade sob a hipótese nula do teste, não probabilidade da hipótese.
 * Referência: Student (Gosset, W. S.) (1908), The probable error of a mean, Biometrika 6(1):1–25, https://doi.org/10.2307/2331554; Abramowitz & Stegun (1964), §26.7.
 */
export function tStudentCdf(t: number, gl: number): number {
  if (Number.isNaN(t) || !(gl > 0)) return Number.NaN;
  if (t === 0) return 0.5;
  if (!Number.isFinite(t)) return t > 0 ? 1 : 0;
  const cauda = caudaT(Math.abs(t), gl);
  return t > 0 ? 1 - cauda : cauda;
}

/**
 * P-valor bicaudal do teste t de Student: P(|T| ≥ |t|).
 * Fórmula: p = I_x(gl/2, ½), com x = gl/(gl + t²).
 * Premissas: nMinimo = gl + 1 do teste que o usa (aqui só se exige gl > 0); resíduos aproximadamente normais ou n grande; t finito (±∞ → 0; NaN → NaN); sem lacunas. Vedação: p-valor não é a probabilidade de a hipótese nula ser verdadeira nem a magnitude do efeito.
 * Referência: Student (Gosset, W. S.) (1908), Biometrika 6(1):1–25, https://doi.org/10.2307/2331554; Abramowitz & Stegun (1964), §26.5.27, https://personal.math.ubc.ca/~cbm/aands/.
 */
export function tStudentPValorBicaudal(t: number, gl: number): number {
  if (Number.isNaN(t) || !(gl > 0)) return Number.NaN;
  if (!Number.isFinite(t)) return 0;
  return betaIncompletaRegularizada(gl / (gl + t * t), gl / 2, 0.5);
}

/**
 * Quantil da t de Student (inversa da CDF) por Newton-Raphson com salvaguarda de bisseção.
 * Fórmula: resolve P(T > t) = min(p, 1−p) em t > 0 com f(t) = ½·I_x(ν/2, ½) − q, f′(t) = −pdf(t), pdf(t) = Γ((ν+1)/2)/(√(νπ)·Γ(ν/2)) · (1 + t²/ν)^−(ν+1)/2; sinal por simetria.
 * Premissas: nMinimo = não se aplica; 0 < p < 1 (0 → −∞, 1 → +∞), gl ≥ 1 real (outros → NaN); precisão < 1e-10 para todo gl ≥ 1, inclusive gl = 1 (Cauchy) e caudas; sem lacunas. Vedação: quantil sob normalidade dos resíduos; não é limite de confiança sem as hipóteses do modelo.
 * Referência: Press et al. (2007), Numerical Recipes, 3ª ed., §9.4 (rtsafe); Student (Gosset, W. S.) (1908), Biometrika 6(1):1–25; Abramowitz & Stegun (1964), §26.7.
 */
export function tStudentQuantil(p: number, gl: number): number {
  if (!(p >= 0 && p <= 1) || !(gl >= 1)) return Number.NaN;
  if (p === 0) return Number.NEGATIVE_INFINITY;
  if (p === 1) return Number.POSITIVE_INFINITY;
  if (p === 0.5) return 0;
  const q = Math.min(p, 1 - p);
  const lnC = lnGamma((gl + 1) / 2) - lnGamma(gl / 2) - 0.5 * Math.log(gl * Math.PI);
  const pdf = (t: number) => Math.exp(lnC - ((gl + 1) / 2) * Math.log1p((t * t) / gl));
  let lo = 0, hi = 1;
  while (caudaT(hi, gl) > q && hi < 1e300) { lo = hi; hi *= 2; }
  let t = (lo + hi) / 2;
  for (let i = 0; i < 300; i++) {
    const f = caudaT(t, gl) - q;
    if (f > 0) lo = t; else hi = t;
    const d = -pdf(t);
    let prox = t - f / d;
    if (!(prox > lo && prox < hi) || !Number.isFinite(prox)) prox = (lo + hi) / 2;
    if (Math.abs(prox - t) <= 1e-14 * Math.max(1, Math.abs(prox))) { t = prox; break; }
    t = prox;
  }
  return p < 0.5 ? -t : t;
}

/**
 * P-valor superior da distribuição F de Snedecor: P(F ≥ f).
 * Fórmula: p = I_x(gl2/2, gl1/2), com x = gl2/(gl2 + gl1·f).
 * Premissas: nMinimo = gl1 + gl2 + 1 do modelo que a usa (aqui só gl1 > 0, gl2 > 0); f ≥ 0 (f ≤ 0 → 1; +∞ → 0; NaN → NaN); resíduos aproximadamente normais. Vedação: p-valor de F não mede tamanho do efeito nem R² é probabilidade.
 * Referência: Snedecor, G. W. (1934), Calculation and Interpretation of Analysis of Variance and Covariance, Collegiate Press; Abramowitz & Stegun (1964), §26.6.2, https://personal.math.ubc.ca/~cbm/aands/.
 */
export function fSnedecorPValorSuperior(f: number, gl1: number, gl2: number): number {
  if (Number.isNaN(f) || !(gl1 > 0) || !(gl2 > 0)) return Number.NaN;
  if (f <= 0) return 1;
  if (f === Number.POSITIVE_INFINITY) return 0;
  return betaIncompletaRegularizada(gl2 / (gl2 + gl1 * f), gl2 / 2, gl1 / 2);
}

/**
 * P-valor superior da distribuição qui-quadrado: P(χ² ≥ q).
 * Fórmula: p = Q(gl/2, q/2), com Q a gama incompleta regularizada superior.
 * Premissas: nMinimo = não se aplica aqui (o teste chamador exige frequências esperadas ≥ 5 pela regra de Cochran); gl > 0, q ≥ 0 (q ≤ 0 → 1; +∞ → 0; NaN → NaN). Vedação: p-valor não é a probabilidade da hipótese nula nem prova de aleatoriedade.
 * Referência: Pearson, K. (1900), On the criterion that a given system of deviations…, Philosophical Magazine 50(302):157–175, https://doi.org/10.1080/14786440009463897; Abramowitz & Stegun (1964), §26.4.19.
 */
export function quiQuadradoPValorSuperior(q: number, gl: number): number {
  if (Number.isNaN(q) || !(gl > 0)) return Number.NaN;
  if (q <= 0) return 1;
  return gamaIncompletaRegularizadaQ(gl / 2, q / 2);
}
