/**
 * Taxa por 100 mil habitantes, método #1 (resultado).
 * Fórmula: taxa = ocorrências ÷ população × 100.000, com IC de Poisson (Byar).
 * Premissas: nMinimo = 1 recorte com população > 0; ocorrências inteiras ≥ 0 (contagem 0 usa limite inferior 0); sem outliers; lacuna rejeitada (null), nunca zero. Vedação: taxa não é risco individual; população pequena gera IC largo; correlação ≠ causalidade.
 * Referência: IPEA/FBSP, Atlas da Violência; Breslow, N. E.; Day, N. E. (1987), Statistical Methods in Cancer Research, vol. 2, IARC, p. 69, https://publications.iarc.who.int/; Garwood, F. (1936), Biometrika 28:437–442.
 */
export interface TaxaResultado { ocorrencias: number; populacao: number; taxa: number; ic: { inferior: number; superior: number; nivel: number }; metodo_ic: string }

const Z: Record<number, number> = { 0.9: 1.6448536269514722, 0.95: 1.959963984540054, 0.99: 2.5758293035489004 };

/**
 * Taxa por 100 mil habitantes com IC de Poisson (aproximação de Byar), método #1.
 * Fórmula: taxa = o ÷ pop × 100.000; IC = [o(1 − 1/9o − z/3√o)³, (o+1)(1 − 1/9(o+1) + z/3√(o+1))³] × 100.000 ÷ pop; acompanha de perto o intervalo exato de Garwood.
 * Premissas: nMinimo = 1 recorte; ocorrências inteiras ≥ 0 e população finita > 0; nível 0,90/0,95/0,99; entrada inválida → null (lacuna nunca vira zero); contagem 0 tem limite inferior 0; sem outliers. Vedação: taxa não é risco individual nem causalidade; população pequena → IC largo.
 * Referência: Breslow, N. E.; Day, N. E. (1987), Statistical Methods in Cancer Research, vol. 2 (IARC Scientific Publications 82), p. 69, https://publications.iarc.who.int/; Garwood, F. (1936), Biometrika 28:437–442; IPEA/FBSP, Atlas da Violência.
 */
export function taxaPor100mil(ocorrencias: number, populacao: number, nivel = 0.95): TaxaResultado | null {
  const z = Z[nivel];
  if (!z || !Number.isInteger(ocorrencias) || ocorrencias < 0 || !Number.isFinite(populacao) || populacao <= 0) return null;
  const o = ocorrencias;
  const inf = o === 0 ? 0 : o * (1 - 1 / (9 * o) - z / (3 * Math.sqrt(o))) ** 3;
  const sup = (o + 1) * (1 - 1 / (9 * (o + 1)) + z / (3 * Math.sqrt(o + 1))) ** 3;
  const k = 100_000 / populacao;
  return { ocorrencias: o, populacao, taxa: o * k, ic: { inferior: inf * k, superior: sup * k, nivel }, metodo_ic: 'Poisson, aproximação de Byar' };
}
