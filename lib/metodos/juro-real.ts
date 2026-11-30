import { jurosReais } from '@/lib/correcao-calculo';

/**
 * Juro real ex-post pela equação de Fisher (i = Selic acumulada, π = IPCA acumulado, ambos em % no mesmo período).
 * Fórmula: (1 + i) = (1 + r)(1 + π) ⇒ r = (1 + i) ÷ (1 + π) − 1; não é a diferença simples Selic − IPCA (só aproximação para taxas pequenas).
 * Premissas: nMinimo = 1 par de taxas; taxas finitas e π > −100 % (senão null, nunca 0); mesmo período para i e π; sem outliers. Vedação: juro real ex-post é resultado observado, não expectativa ex-ante nem retorno garantido; não é causal.
 * Referência: Fisher, I. (1930), The Theory of Interest, Macmillan, https://oll.libertyfund.org/titles/fisher-the-theory-of-interest.
 */
export function juroReal(nominalPct: number, inflacaoPct: number): number | null {
  if (!Number.isFinite(nominalPct) || !Number.isFinite(inflacaoPct) || inflacaoPct <= -100) return null;
  return jurosReais(nominalPct, inflacaoPct);
}
