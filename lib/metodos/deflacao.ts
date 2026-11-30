/**
 * Valores reais (deflacionamento), método #17.
 * Fórmula: V_real,t = V_nominal,t × (IPCA_base ÷ IPCA_t), com nível = produto dos fatores mensais (1 + i/100).
 * Premissas: nMinimo = 1 mês de taxa entre os meses; mês ausente é erro, nunca interpolado nem tratado como 0 %; valor finito; datas AAAA-MM; sem outliers (índice oficial). Vedação: valor real é comparação de poder de compra pelo índice escolhido, não causalidade nem valor de mercado.
 * Referência: IBGE (2024), Nota técnica do Índice Nacional de Preços ao Consumidor Amplo (IPCA), https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html; Nexo Jornal (2025), "Por que corrigir os dados pela inflação".
 */
import type { SeriesPoint } from '@/lib/contracts';
import { mesDe } from '@/lib/correcao-calculo';

export type DeflacaoResultado =
  | { ok: true; real: number; fator: number; de: string; para: string }
  | { ok: false; erro: string };

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Fator que leva um valor do mês `mes` para o poder de compra do mês `base`.
 * Fórmula: fator = nível(base) ÷ nível(mes), com nível = Π(1 + i_t/100).
 * Premissas: nMinimo = 1 taxa quando mes ≠ base; meses no formato AAAA-MM; mês sem taxa finita → erro (lacuna nunca vira 0 %); sem outliers. Vedação: o fator vale só para o índice informado; não é causal.
 * Referência: IBGE (2024), Nota técnica do IPCA, https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html.
 */
export function fatorDeflator(taxas: SeriesPoint[], mes: string, base: string): { ok: true; fator: number } | { ok: false; erro: string } {
  if (!MES.test(mes) || !MES.test(base)) return { ok: false, erro: 'Datas no formato AAAA-MM.' };
  if (mes === base) return { ok: true, fator: 1 };
  const [ini, fim] = mes < base ? [mes, base] : [base, mes];
  const porMes = new Map(taxas.map(p => [mesDe(p.date), p.value]));
  // Variação acumulada entre (ini, fim]: os meses depois de `ini` até `fim`, inclusive.
  let acum = 1;
  const d = new Date(`${ini}-01T00:00:00Z`);
  const faltam: string[] = [];
  for (d.setUTCMonth(d.getUTCMonth() + 1); d.toISOString().slice(0, 7) <= fim; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const m = d.toISOString().slice(0, 7);
    const t = porMes.get(m);
    if (t === undefined || !Number.isFinite(t)) faltam.push(m); else acum *= 1 + t / 100;
  }
  if (faltam.length) return { ok: false, erro: `Sem taxa publicada para ${faltam.slice(0, 3).join(', ')}${faltam.length > 3 ? ` e mais ${faltam.length - 3}` : ''}.` };
  // mes < base: nível(base)/nível(mes) = acum; mes > base: inverso.
  return { ok: true, fator: mes < base ? acum : 1 / acum };
}

/**
 * Valor nominal de `mes` expresso em reais de `base`.
 * Fórmula: V_real = V × nível(base) ÷ nível(mes), nível = Π(1 + i_t/100).
 * Premissas: nMinimo = 1 taxa quando mes ≠ base; valor finito; mês ausente → erro (nunca interpolado nem zero); sem outliers. Vedação: reais constantes não implicam causalidade nem preço de mercado do bem.
 * Referência: IBGE (2024), Nota técnica do IPCA, https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html.
 */
export function deflacionar(valor: number, taxas: SeriesPoint[], mes: string, base: string): DeflacaoResultado {
  if (!Number.isFinite(valor)) return { ok: false, erro: 'Valor inválido.' };
  const f = fatorDeflator(taxas, mes, base);
  if (!f.ok) return f;
  return { ok: true, real: valor * f.fator, fator: f.fator, de: mes, para: base };
}
