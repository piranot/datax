/**
 * Quantis estratificados com pesos fixos do período-base (absorvido de `itbi-sp`).
 * A amostra é dividida em estratos (tipo e padrão do imóvel) com pesos FIXOS: cada observação do estrato s recebe peso w_s ÷ n_s,
 * e o quantil sai da distribuição ponderada. A mediana não sobe só porque, num mês, vendeu-se mais imóvel de padrão alto (efeito de composição).
 * Estrato ausente na célula sai da conta e os pesos restantes são renormalizados pelo peso total.
 */
import type { ResultadoMatematico } from '@/lib/math/types';

/** Observação com valor `v` e rótulo de estrato `s`. */
export interface ObsEstrato { v: number; s: string }

/**
 * Peso mínimo de um estrato que não existia no período-base (evita peso zero para estrato novo).
 * Fórmula: w_s = max(w_base,s ; 0,0005).
 * Premissas: nMinimo = não se aplica (constante); evita que estrato novo seja descartado silenciosamente — nunca converte lacuna em zero de valor; vedação: não usar como peso substantivo nem para inflar estratos raros.
 * Referência: Prasad, N.; Richards, A. (2008), Improving Median Housing Price Indexes through Stratification, Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20.
 */
export const PESO_MIN_ESTRATO = 0.0005;

type Validacao = { ok: true } | { ok: false; erro: string; codigo: 'entrada-invalida' | 'amostra-insuficiente' };

function validar(obs: ObsEstrato[], pesos: Record<string, number>, ps: number[], nMinimo: number): Validacao {
  if (obs.some(o => typeof o.v !== 'number' || !Number.isFinite(o.v))) return { ok: false, erro: 'Valores devem ser números finitos (NaN/Infinity rejeitados; lacuna não vira zero).', codigo: 'entrada-invalida' };
  if (Object.values(pesos).some(w => !Number.isFinite(w) || w < 0)) return { ok: false, erro: 'Pesos de estrato devem ser finitos e não negativos.', codigo: 'entrada-invalida' };
  if (ps.some(p => !Number.isFinite(p) || p < 0 || p > 1)) return { ok: false, erro: 'Quantis devem estar em [0, 1].', codigo: 'entrada-invalida' };
  if (obs.length < nMinimo || obs.length === 0) return { ok: false, erro: `Amostra insuficiente: n = ${obs.length} < ${Math.max(nMinimo, 1)}.`, codigo: 'amostra-insuficiente' };
  return { ok: true };
}

/**
 * Quantis ponderados por estrato (pesos fixos do período-base).
 * Fórmula: w_i = max(W_s ; 0,0005) ÷ n_s; ordenados por v; posição central π_i = (Σ_{j<i} w_j + w_i/2) ÷ Σ w; q(p) = v_{i−1} + (p − π_{i−1})/(π_i − π_{i−1}) · (v_i − v_{i−1}), com p ≤ π_1 → v_min e p ≥ π_n → v_max.
 * Premissas: nMinimo = 1 por padrão (configurável em `opcoes.nMinimo`; abaixo disso devolve null); rejeita NaN/Infinity em v, pesos negativos e p fora de [0, 1]; empates mantêm ordem estável e interpolam entre pontos iguais sem viés; estrato ausente sai da conta e os pesos são renormalizados; estrato novo recebe o piso 0,0005; sem outliers removidos (mediana é robusta). Vedação: com poucas observações por estrato a mediana é descritiva, não inferência sobre o município; não é índice de preços de repeat-sales.
 * Referência: Prasad, N.; Richards, A. (2008), Improving Median Housing Price Indexes through Stratification, Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20; Eurostat/ILO/IMF/OECD/UN/World Bank (2013), Handbook on Residential Property Prices Indices (RPPI), Cap. 4, https://doi.org/10.2785/34007.
 */
export function quantisEstratificados(obs: ObsEstrato[], pesos: Record<string, number>, ps: number[], opcoes?: { nMinimo?: number }): number[] | null {
  if (!validar(obs, pesos, ps, opcoes?.nMinimo ?? 1).ok) return null;
  const n = new Map<string, number>();
  for (const o of obs) n.set(o.s, (n.get(o.s) ?? 0) + 1);
  const pontos = obs.map(o => ({ v: o.v, w: Math.max(pesos[o.s] ?? 0, PESO_MIN_ESTRATO) / n.get(o.s)! })).sort((a, b) => a.v - b.v);
  const total = pontos.reduce((a, p) => a + p.w, 0);
  const pos: number[] = [];
  let acum = 0;
  for (const p of pontos) { pos.push((acum + p.w / 2) / total); acum += p.w; }
  return ps.map(p => {
    if (p <= pos[0]) return pontos[0].v;
    if (p >= pos[pos.length - 1]) return pontos[pontos.length - 1].v;
    let i = 1;
    while (pos[i] < p) i++;
    const f = (p - pos[i - 1]) / (pos[i] - pos[i - 1]);
    return pontos[i - 1].v + f * (pontos[i].v - pontos[i - 1].v);
  });
}

/**
 * Mediana estratificada (quantil 0,5 com pesos fixos de estrato).
 * Fórmula: mediana = q(0,5) de `quantisEstratificados`, com w_i = max(W_s ; 0,0005) ÷ n_s; com pesos proporcionais ao tamanho dos estratos equivale à mediana simples (interpolação por pontos médios).
 * Premissas: nMinimo = 1 por padrão (`opcoes.nMinimo`); rejeita NaN/Infinity e pesos negativos; devolve null em entrada inválida (nunca 0); estrato ausente renormaliza. Vedação: estatística descritiva; não é causal nem estimativa de preço de um imóvel específico.
 * Referência: Prasad, N.; Richards, A. (2008), Improving Median Housing Price Indexes through Stratification, Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20; Eurostat et al. (2013), Handbook on RPPI, Cap. 4, https://doi.org/10.2785/34007.
 */
export const medianaEstratificada = (obs: ObsEstrato[], pesos: Record<string, number>, opcoes?: { nMinimo?: number }): number | null =>
  quantisEstratificados(obs, pesos, [0.5], opcoes)?.[0] ?? null;

/**
 * Mediana estratificada oficial: mediana, quartis, n e estratos presentes, com resultado tipado.
 * Fórmula: (q1, mediana, q3) = quantisEstratificados(obs, pesos, [0,25; 0,5; 0,75]), pesos w_i = max(W_s ; 0,0005) ÷ n_s.
 * Premissas: nMinimo = 5 (padrão; abaixo → 'amostra-insuficiente'); NaN/Infinity, pesos negativos → 'entrada-invalida'; estrato com peso omitido recebe o piso 0,0005 e gera aviso; lacuna nunca vira zero. Vedação: n pequeno por estrato torna os quartis instáveis — publicar sempre n e estratos; descrição, não inferência.
 * Referência: Prasad, N.; Richards, A. (2008), Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20; Eurostat/ILO/IMF/OECD/UN/World Bank (2013), Handbook on Residential Property Prices Indices (RPPI), Cap. 4, https://doi.org/10.2785/34007.
 */
export function medianaEstratificadaOficial(obs: ObsEstrato[], pesos: Record<string, number>, nMinimo = 5): ResultadoMatematico<{ mediana: number; q1: number; q3: number; n: number; estratosPresentes: number }> {
  const v = validar(obs, pesos, [0.25, 0.5, 0.75], nMinimo);
  if (!v.ok) return { ok: false, erro: v.erro, codigo: v.codigo };
  const q = quantisEstratificados(obs, pesos, [0.25, 0.5, 0.75], { nMinimo })!;
  const presentes = new Set(obs.map(o => o.s));
  const avisos = [...presentes].filter(s => !(s in pesos)).map(s => `Estrato "${s}" sem peso no período-base: aplicado o piso ${PESO_MIN_ESTRATO}.`);
  return { ok: true, dados: { q1: q[0], mediana: q[1], q3: q[2], n: obs.length, estratosPresentes: presentes.size }, metodoId: 'mediana-estratificada', avisos };
}

/**
 * Pesos fixos do período-base: participação de cada estrato na amostra-base (soma ≈ 1).
 * Fórmula: W_s = n_s ÷ n, arredondado a 6 casas.
 * Premissas: nMinimo = 1 (lista vazia → objeto vazio); contagem simples sem ponderação adicional; sem tratamento de outliers (só rótulos). Vedação: pesos refletem a composição do período-base, não importância econômica nem causalidade.
 * Referência: Prasad, N.; Richards, A. (2008), Journal of Real Estate Research 30(1):45–72, https://www.tandfonline.com/loi/rjer20; Eurostat et al. (2013), Handbook on RPPI, Cap. 4, https://doi.org/10.2785/34007.
 */
export function pesosDoBase(estratos: string[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const s of estratos) c[s] = (c[s] ?? 0) + 1;
  const t = estratos.length || 1;
  for (const s of Object.keys(c)) c[s] = Math.round((c[s] / t) * 1e6) / 1e6;
  return c;
}
