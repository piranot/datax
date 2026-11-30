/**
 * Proporção com intervalo de Wilson, método #12 (resultado).
 * Fórmula: p = x ÷ n; IC = (p + z²/2n ± z·√(p(1−p)/n + z²/4n²)) ÷ (1 + z²/n).
 * Premissas: nMinimo = 1 (n inteiro > 0); x inteiro em [0, n]; níveis 0,90/0,95/0,99; sem outliers; contagem zero é dado, lacuna é rejeitada (null). Vedação: seção eleitoral não é amostra aleatória — o IC descreve a incerteza de contagem pequena, não inferência para a cidade; proporção ≠ causalidade.
 * Referência: Wilson, E. B. (1927), JASA 22(158):209–212, https://doi.org/10.1080/01621459.1927.10502953; Brown, L. D.; Cai, T. T.; DasGupta, A. (2001), Statistical Science 16(2):101–133, https://doi.org/10.1214/ss/1009213286.
 */
export interface WilsonResultado { x: number; n: number; p: number; inferior: number; superior: number; nivel: number }

const Z: Record<number, number> = { 0.9: 1.6448536269514722, 0.95: 1.959963984540054, 0.99: 2.5758293035489004 };

/**
 * Proporção com intervalo de Wilson, método #12.
 * Fórmula: p = x ÷ n; IC = (p + z²/2n ± z·√(p(1−p)/n + z²/4n²)) ÷ (1 + z²/n), limitado a [0, 1].
 * Premissas: nMinimo = 1 (n inteiro > 0); x inteiro com 0 ≤ x ≤ n; nível 0,90/0,95/0,99; entrada inválida → null (nunca 0); sem outliers. Vedação: IC de contagem pequena, não inferência para a cidade (seção não é amostra aleatória); proporção ≠ causalidade.
 * Referência: Wilson, E. B. (1927), JASA 22(158):209–212, https://doi.org/10.1080/01621459.1927.10502953; Brown, Cai & DasGupta (2001), Statistical Science 16(2):101–133, https://doi.org/10.1214/ss/1009213286.
 */
export function proporcaoWilson(x: number, n: number, nivel = 0.95): WilsonResultado | null {
  const z = Z[nivel];
  if (!z || !Number.isInteger(x) || !Number.isInteger(n) || n <= 0 || x < 0 || x > n) return null;
  const p = x / n, z2 = z * z;
  const centro = (p + z2 / (2 * n)) / (1 + z2 / n);
  const meia = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { x, n, p, inferior: Math.max(0, centro - meia), superior: Math.min(1, centro + meia), nivel };
}
