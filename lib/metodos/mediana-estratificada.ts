/**
 * Mediana estratificada de preços de imóveis (reexporta `@/lib/math/stratified-quantiles`; a implementação mora em `lib/math`).
 * Fórmula: w_i = max(W_s ; 0,0005) ÷ n_s; posição central (Σ_{j<i} w_j + w_i/2) ÷ Σ w; interpolação linear entre pontos vizinhos.
 * Premissas: nMinimo = 5 na versão oficial; rejeita NaN/Infinity e pesos negativos; estrato ausente renormaliza; lacuna nunca vira zero; descrição, não causalidade.
 * Referência: Prasad, N.; Richards, A. (2008), Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20; Eurostat et al. (2013), Handbook on Residential Property Prices Indices, Cap. 4, https://doi.org/10.2785/34007.
 */
export * from '@/lib/math/stratified-quantiles';
