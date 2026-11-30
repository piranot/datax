/**
 * Dispersão, médias de preços elementares, outliers robustos e concentração
 * (absorvido de `precos-publico` + ANP + CADE/Gini). Erros de domínio viram `ResultadoMatematico`; lacuna nunca vira zero.
 */
import type { ResultadoMatematico } from '@/lib/math/types';

const falha = (codigo: 'amostra-insuficiente' | 'entrada-invalida' | 'variancia-nula' | 'dominio-invalido', erro: string) => ({ ok: false as const, erro, codigo });
const todosFinitos = (v: number[]) => v.every(x => typeof x === 'number' && Number.isFinite(x));
const soma = (v: number[]) => v.reduce((a, x) => a + x, 0);

/**
 * Quantil por interpolação linear, Tipo 7 de Hyndman & Fan (padrão do R e do NumPy).
 * Fórmula: pos = (n − 1)·p; h = ⌊pos⌋; Q(p) = x_(h+1) + (pos − h)·(x_(h+2) − x_(h+1)) sobre a cópia ordenada.
 * Premissas: nMinimo = 1; rejeita vetor vazio, NaN/Infinity e p fora de [0, 1] devolvendo null (lacuna nunca vira zero); empates tratados naturalmente (valores iguais); não remove outliers (quantis são robustos); não altera o array de entrada. Vedação: quantil amostral é descritivo; sem n adequado não estima o quantil populacional.
 * Referência: Hyndman, R. J.; Fan, Y. (1996), Sample Quantiles in Statistical Packages, The American Statistician 50(4):361–365, https://doi.org/10.1080/00031305.1996.10473566.
 */
export function quantilLinear(valores: number[], p: number): number | null {
  if (!valores.length || !todosFinitos(valores) || !Number.isFinite(p) || p < 0 || p > 1) return null;
  const s = [...valores].sort((a, b) => a - b);
  const pos = (s.length - 1) * p;
  const h = Math.floor(pos);
  return h + 1 < s.length ? s[h] + (pos - h) * (s[h + 1] - s[h]) : s[h];
}

/**
 * Dispersão de uma amostra de preços: quartis, IQR, coeficiente de variação e spread relativo.
 * Fórmula: IQR = Q3 − Q1 (Tipo 7); dispersão relativa = IQR ÷ |mediana|; s = √(Σ(x−x̄)²/(n−1)); CV = s ÷ x̄; spread = (máx − mín) ÷ x̄.
 * Premissas: nMinimo = 4 por padrão (mínimo absoluto 3; valores menores são elevados a 3); rejeita NaN/Infinity; sem remoção de outliers (use `filtrarOutliersMad` antes, de forma explícita); empates aceitos; razões com denominador 0 viram null, nunca NaN/0. Vedação: dispersão descreve a amostra coletada, não prova cartel, má-fé ou diferença de qualidade.
 * Referência: Tukey, J. W. (1977), Exploratory Data Analysis, Addison-Wesley; ANP (2020), Levantamento de Preços de Combustíveis: metodologia, https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis.
 */
export function dispersaoInterquartil(valores: number[], opcoes?: { nMinimo?: number }): ResultadoMatematico<{ n: number; mediana: number; q1: number; q3: number; iqr: number; dispersaoRelativaMediana: number | null; minimo: number; maximo: number; media: number; desvioPadraoAmostral: number; coeficienteVariacao: number | null; spreadRelativo: number | null }> {
  const nMin = Math.max(3, opcoes?.nMinimo ?? 4);
  if (!todosFinitos(valores)) return falha('entrada-invalida', 'Valores devem ser números finitos (NaN/Infinity rejeitados).');
  const n = valores.length;
  if (n < nMin) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${n} < ${nMin}.`);
  const q1 = quantilLinear(valores, 0.25)!, mediana = quantilLinear(valores, 0.5)!, q3 = quantilLinear(valores, 0.75)!;
  const media = soma(valores) / n;
  const desvio = Math.sqrt(soma(valores.map(x => (x - media) ** 2)) / (n - 1));
  const minimo = Math.min(...valores), maximo = Math.max(...valores);
  return {
    ok: true, metodoId: 'dispersao-interquartil', avisos: [],
    dados: { n, mediana, q1, q3, iqr: q3 - q1, dispersaoRelativaMediana: mediana === 0 ? null : (q3 - q1) / Math.abs(mediana), minimo, maximo, media, desvioPadraoAmostral: desvio, coeficienteVariacao: media === 0 ? null : desvio / media, spreadRelativo: media === 0 ? null : (maximo - minimo) / media },
  };
}

const ln = (v: number[]) => soma(v.map(Math.log)) / v.length;

/**
 * Média geométrica de preços (elementar de Jevons).
 * Fórmula: P̄_G = (Π p_i)^(1/n) = exp((1/n)·Σ ln p_i).
 * Premissas: nMinimo = 3 por padrão (mínimo 1); exige p > 0 finito (zero, negativo, NaN ou lacuna → 'entrada-invalida', nunca tratados como zero); sem tratamento de outliers (aplique `filtrarOutliersMad` explicitamente); empates irrelevantes. Vedação: média de preços de produtos heterogêneos não é índice de inflação sem pareamento de itens.
 * Referência: OIT/FMI/OCDE/Eurostat/ONU/Banco Mundial (2020), Consumer Price Index Manual: Concepts and Methods, Cap. 6, https://www.imf.org/en/Data/Statistics/cpi-manual.
 */
export function mediaGeometricaJevons(precos: number[], nMinimo = 3): ResultadoMatematico<{ n: number; mediaGeometrica: number }> {
  if (!precos.every(p => Number.isFinite(p) && p > 0)) return falha('entrada-invalida', 'Preços devem ser finitos e estritamente positivos.');
  if (precos.length < Math.max(1, nMinimo)) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${precos.length} < ${Math.max(1, nMinimo)}.`);
  return { ok: true, dados: { n: precos.length, mediaGeometrica: Math.exp(ln(precos)) }, metodoId: 'media-geometrica-jevons', avisos: [] };
}

/**
 * Índice elementar de Jevons: razão das médias geométricas de preços (atual ÷ base).
 * Fórmula: P_J = (Π p_t,i)^(1/n_t) ÷ (Π p_0,i)^(1/n_0) = exp(mean ln p_t − mean ln p_0); variação % = (P_J − 1)·100; satisfaz reversão temporal P_J(0→1)·P_J(1→0) = 1.
 * Premissas: nMinimo = 3 por padrão em cada período; p > 0 finito; períodos podem ter n diferente, mas só a mesma cesta de itens garante comparabilidade (aviso emitido se nAtual ≠ nBase); sem tratamento automático de outliers; lacuna não vira zero. Vedação: índice elementar não é IPCA nem mede causa da variação.
 * Referência: OIT/FMI/OCDE/Eurostat/ONU/Banco Mundial (2020), Consumer Price Index Manual: Concepts and Methods, Cap. 6, https://www.imf.org/en/Data/Statistics/cpi-manual.
 */
export function indiceElementarJevons(precosAtuais: number[], precosBase: number[], nMinimo = 3): ResultadoMatematico<{ indice: number; variacaoPct: number; mediaAtual: number; mediaBase: number; nAtual: number; nBase: number }> {
  const a = mediaGeometricaJevons(precosAtuais, nMinimo), b = mediaGeometricaJevons(precosBase, nMinimo);
  if (!a.ok) return a;
  if (!b.ok) return b;
  const indice = Math.exp(ln(precosAtuais) - ln(precosBase));
  const avisos = a.dados.n !== b.dados.n ? ['Número de preços difere entre os períodos: confirme que a cesta de itens é a mesma.'] : [];
  return { ok: true, dados: { indice, variacaoPct: (indice - 1) * 100, mediaAtual: a.dados.mediaGeometrica, mediaBase: b.dados.mediaGeometrica, nAtual: precosAtuais.length, nBase: precosBase.length }, metodoId: 'media-geometrica-jevons', avisos };
}

const medianaDe = (v: number[]) => quantilLinear(v, 0.5)!;

/**
 * Filtro de outliers pelo escore Z modificado (MAD), com fallback pelo desvio médio absoluto.
 * Fórmula: M_i = 0,6744897501960817·(x_i − mediana) ÷ MAD, MAD = mediana(|x_i − mediana|); outlier se |M_i| > limiar (3,5). Se MAD = 0: M_i = (x_i − mediana) ÷ (1,2533141373155001·meanAD), meanAD = média(|x_i − mediana|); se meanAD = 0, nenhum outlier.
 * Premissas: nMinimo = 3; limiar > 0 finito; rejeita NaN/Infinity; empates e MAD = 0 tratados pelo fallback; os removidos são devolvidos (nunca descartados em silêncio) e a ordem original é preservada. Vedação: outlier estatístico não é erro de dado nem fraude — investigar antes de excluir; remover pontos altera as estatísticas posteriores.
 * Referência: Iglewicz, B.; Hoaglin, D. C. (1993), How to Detect and Handle Outliers, ASQC Basic References in Quality Control vol. 16, ASQC Quality Press.
 */
export function filtrarOutliersMad(valores: number[], limiar = 3.5): ResultadoMatematico<{ limpos: number[]; removidos: number[]; mediana: number; mad: number; usouFallbackMeanAd: boolean; escores: number[] }> {
  if (!todosFinitos(valores) || !Number.isFinite(limiar) || limiar <= 0) return falha('entrada-invalida', 'Valores finitos e limiar > 0 são obrigatórios.');
  if (valores.length < 3) return falha('amostra-insuficiente', `Amostra insuficiente: n = ${valores.length} < 3.`);
  const mediana = medianaDe(valores);
  const desvios = valores.map(x => Math.abs(x - mediana));
  const mad = medianaDe(desvios);
  const meanAd = soma(desvios) / valores.length;
  const usouFallbackMeanAd = mad === 0;
  const escores = valores.map(x => {
    if (!usouFallbackMeanAd) return (0.6744897501960817 * (x - mediana)) / mad;
    return meanAd === 0 ? 0 : (x - mediana) / (1.2533141373155001 * meanAd);
  });
  const limpos: number[] = [], removidos: number[] = [];
  valores.forEach((x, i) => (Math.abs(escores[i]) > limiar ? removidos : limpos).push(x));
  return { ok: true, dados: { limpos, removidos, mediana, mad, usouFallbackMeanAd, escores }, metodoId: 'outliers-mad', avisos: usouFallbackMeanAd ? ['MAD = 0: usado o desvio médio absoluto (fallback de Iglewicz & Hoaglin).'] : [] };
}

/**
 * Concentração: HHI (normalizado e em escala CADE) e coeficiente de Gini.
 * Fórmula: s_i = x_i ÷ Σx; HHI_CADE = 10.000·Σ s_i²; HHI_norm = (Σ s_i² − 1/n) ÷ (1 − 1/n) (1 se n = 1); Gini discreto G = Σ_i (2i − n − 1)·x_(i) ÷ (n·Σx), x_(i) ordenado crescente. Classificação CADE: < 1.500 não concentrado; 1.500–2.500 moderadamente; > 2.500 altamente.
 * Premissas: nMinimo = 1 (Gini = 0 para n = 1); exige x ≥ 0 finito e Σx > 0 (zeros legítimos entram como participação nula; NaN/lacuna é rejeitada, nunca vira zero); sem remoção de outliers; empates não afetam. Vedação: HHI/Gini descrevem a distribuição observada; concentração não prova abuso de poder de mercado nem desigualdade causada por agente específico.
 * Referência: Hirschman, A. O. (1945), National Power and the Structure of Foreign Trade, University of California Press; CADE (2016), Guia de Análise de Atos de Concentração Horizontal (Guia H), https://www.gov.br/cade/pt-br; Sen, A. (1973), On Economic Inequality, Oxford: Clarendon Press, https://doi.org/10.1093/0198281935.001.0001.
 */
export function concentracaoHhiGini(valores: number[]): ResultadoMatematico<{ n: number; hhiNormalizado: number; hhiCade: number; gini: number; classificacaoCade: 'nao-concentrado' | 'moderadamente-concentrado' | 'altamente-concentrado' }> {
  const n = valores.length;
  if (n < 1) return falha('amostra-insuficiente', 'Informe ao menos um valor.');
  if (!valores.every(x => Number.isFinite(x) && x >= 0)) return falha('entrada-invalida', 'Valores devem ser finitos e não negativos.');
  const total = soma(valores);
  if (!(total > 0)) return falha('dominio-invalido', 'A soma dos valores deve ser positiva.');
  const h = soma(valores.map(x => (x / total) ** 2));
  const hhiCade = 10_000 * h;
  const ord = [...valores].sort((a, b) => a - b);
  const gini = n === 1 ? 0 : ord.reduce((a, x, i) => a + (2 * (i + 1) - n - 1) * x, 0) / (n * total);
  const classificacaoCade = hhiCade < 1500 ? 'nao-concentrado' : hhiCade <= 2500 ? 'moderadamente-concentrado' : 'altamente-concentrado';
  return { ok: true, dados: { n, hhiNormalizado: n === 1 ? 1 : (h - 1 / n) / (1 - 1 / n), hhiCade, gini, classificacaoCade }, metodoId: 'concentracao-hhi-gini', avisos: [] };
}
