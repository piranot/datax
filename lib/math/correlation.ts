/** Correlação de Pearson e de Spearman com p-valor exato (t de Student) e intervalo de confiança pela transformação z de Fisher. */
import type { ResultadoMatematico } from '@/lib/math/types';
import { normalPadraoQuantil, tStudentPValorBicaudal } from '@/lib/math/distributions';

const falha = (codigo: 'amostra-insuficiente' | 'entrada-invalida' | 'variancia-nula', erro: string) => ({ ok: false as const, erro, codigo });
const RESSALVA_PEARSON = 'Correlação não é causalidade: r mede associação linear entre duas séries, sem controle de terceiras variáveis; o p-valor não é a probabilidade da hipótese.';
const RESSALVA_SPEARMAN = 'Correlação não é causalidade: ρ mede associação monotônica entre postos; o p-valor não é a probabilidade da hipótese e a aproximação t é imprecisa com n pequeno.';

/** Pearson sobre dois vetores já validados; null se variância zero. */
function pearsonNucleo(x: number[], y: number[]): number | null {
  const n = x.length;
  const mx = x.reduce((a, v) => a + v, 0) / n, my = y.reduce((a, v) => a + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  if (!(sxx > 0) || !(syy > 0)) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

function validar(x: number[], y: number[], nivel: number, nMinimo: number): { ok: false; erro: string; codigo: 'amostra-insuficiente' | 'entrada-invalida' } | null {
  if (x.length !== y.length) return { ok: false, erro: 'Os vetores x e y devem ter o mesmo comprimento (pareamento por observação).', codigo: 'entrada-invalida' };
  if (![...x, ...y].every(v => typeof v === 'number' && Number.isFinite(v))) return { ok: false, erro: 'Valores devem ser finitos (NaN/Infinity/lacuna rejeitados; lacuna não vira zero).', codigo: 'entrada-invalida' };
  if (!(nivel > 0 && nivel < 1)) return { ok: false, erro: 'O nível de confiança deve estar em (0, 1).', codigo: 'entrada-invalida' };
  if (x.length < nMinimo) return { ok: false, erro: `Amostra insuficiente: n = ${x.length} < ${nMinimo}.`, codigo: 'amostra-insuficiente' };
  return null;
}

/** Estatística t, p-valor e IC de Fisher (SE_z informado) a partir de r. */
function inferenciaR(r: number, n: number, nivel: number, seZ: number) {
  const gl = n - 2;
  if (Math.abs(r) >= 1 - 1e-15) return { t: r > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY, gl, pValor: 0, ic: { inferior: r, superior: r, nivel } };
  const t = r * Math.sqrt(gl / (1 - r * r));
  const z = Math.atanh(r), zc = normalPadraoQuantil((1 + nivel) / 2);
  return { t, gl, pValor: tStudentPValorBicaudal(t, gl), ic: { inferior: Math.tanh(z - zc * seZ), superior: Math.tanh(z + zc * seZ), nivel } };
}

/**
 * Coeficiente de correlação linear de Pearson com teste t e IC de Fisher.
 * Fórmula: r = Σ(x−x̄)(y−ȳ) ÷ √(Σ(x−x̄)²·Σ(y−ȳ)²); t = r·√((n−2)/(1−r²)) com gl = n−2; IC: tanh(atanh(r) ± z_{(1+nível)/2}·1/√(n−3)).
 * Premissas: nMinimo = 4 por padrão (mínimo 4, pois o IC exige n > 3); nível 0,95 por padrão; rejeita comprimentos diferentes, NaN/Infinity e variância zero ('variancia-nula'); |r| ≥ 1 − 1e-15 retorna pValor = 0 e IC = [r, r] sem NaN; sensível a outliers (inspecione o gráfico — o quarteto de Anscombe mostra r idêntico com estruturas distintas); pares com lacuna devem ser removidos em ambos antes de chamar, nunca preenchidos com zero; hipótese: normalidade bivariada para o IC e o p-valor. Vedação: correlação ≠ causalidade; r² não é probabilidade nem confiança.
 * Referência: Pearson, K. (1896), Mathematical Contributions to the Theory of Evolution III, Philosophical Transactions of the Royal Society A 187:253–318, https://doi.org/10.1098/rsta.1896.0007; Fisher, R. A. (1921), On the probable error of a coefficient of correlation deduced from a small sample, Metron 1:3–32, https://digital.library.adelaide.edu.au/dspace/handle/2440/15169.
 */
export function correlacaoPearson(x: number[], y: number[], opcoes?: { nivel?: number; nMinimo?: number }): ResultadoMatematico<{ n: number; r: number; t: number; gl: number; pValor: number; ic: { inferior: number; superior: number; nivel: number }; ressalva: string }> {
  const nivel = opcoes?.nivel ?? 0.95;
  const erro = validar(x, y, nivel, Math.max(4, opcoes?.nMinimo ?? 4));
  if (erro) return erro;
  const r = pearsonNucleo(x, y);
  if (r === null) return falha('variancia-nula', 'Variância zero em x ou y: correlação indefinida.');
  const n = x.length;
  return { ok: true, dados: { n, r, ...inferenciaR(r, n, nivel, 1 / Math.sqrt(n - 3)), ressalva: RESSALVA_PEARSON }, metodoId: 'correlacao-pearson', avisos: [] };
}

/** Postos médios (mid-ranks) e número de grupos empatados. */
function postosMedios(v: number[]): { postos: number[]; empates: number } {
  const idx = v.map((_, i) => i).sort((a, b) => v[a] - v[b]);
  const postos = new Array<number>(v.length);
  let empates = 0;
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++;
    const medio = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) postos[idx[k]] = medio;
    if (j > i) empates++;
    i = j + 1;
  }
  return { postos, empates };
}

/**
 * Correlação de postos de Spearman com postos médios, teste t e IC de Fieller–Hartley–Pearson.
 * Fórmula: ρ = Pearson(posto(x), posto(y)) com mid-ranks (posto médio) nos empates; t = ρ·√((n−2)/(1−ρ²)), gl = n−2; IC: tanh(atanh(ρ) ± z_{(1+nível)/2}·√(1,06/(n−3))).
 * Premissas: nMinimo = 4 por padrão (mínimo 4, pois SE_z exige n > 3); aviso explícito quando n < 10 (aproximação t e IC imprecisos); empates tratados por postos médios exatos e contados em `empatesX`/`empatesY` (número de grupos de valores iguais); rejeita NaN/Infinity, comprimentos diferentes e variância de postos zero ('variancia-nula'); robusto a outliers por usar postos; lacunas devem ser removidas em pares, nunca viram zero; |ρ| ≥ 1 − 1e-15 retorna pValor = 0 e IC = [ρ, ρ]. Vedação: correlação ≠ causalidade; ρ² não é probabilidade nem confiança; só captura monotonicidade.
 * Referência: Spearman, C. (1904), The proof and measurement of association between two things, American Journal of Psychology 15(1):72–101, https://doi.org/10.2307/1412159; Fieller, E. C.; Hartley, H. O.; Pearson, E. S. (1957), Tests for rank correlation coefficients I, Biometrika 44:470–481, https://doi.org/10.1093/biomet/44.3-4.470; Kendall, M. G.; Gibbons, J. D. (1990), Rank Correlation Methods, 5ª ed., Oxford University Press.
 */
export function correlacaoSpearman(x: number[], y: number[], opcoes?: { nivel?: number; nMinimo?: number }): ResultadoMatematico<{ n: number; rho: number; t: number; gl: number; pValor: number; ic: { inferior: number; superior: number; nivel: number }; empatesX: number; empatesY: number; ressalva: string }> {
  const nivel = opcoes?.nivel ?? 0.95;
  const erro = validar(x, y, nivel, Math.max(4, opcoes?.nMinimo ?? 4));
  if (erro) return erro;
  const px = postosMedios(x), py = postosMedios(y);
  const rho = pearsonNucleo(px.postos, py.postos);
  if (rho === null) return falha('variancia-nula', 'Todos os valores de x ou de y estão empatados: correlação de postos indefinida.');
  const n = x.length;
  const avisos = n < 10 ? [`n = ${n} < 10: aproximação t e IC de Fieller imprecisos; prefira tabelas exatas de ρ.`] : [];
  return { ok: true, dados: { n, rho, ...inferenciaR(rho, n, nivel, Math.sqrt(1.06 / (n - 3))), empatesX: px.empates, empatesY: py.empates, ressalva: RESSALVA_SPEARMAN }, metodoId: 'correlacao-spearman', avisos };
}
