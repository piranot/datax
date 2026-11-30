/** Parte pura da correção monetária (sem fs nem rede): usada no servidor, na API e no navegador. */
import type { SeriesPoint } from '@/lib/contracts';

export type IndiceId = 'ipca' | 'inpc' | 'ipca15' | 'igpm' | 'igpdi' | 'incc' | 'ipcfipe' | 'selic';
export type GrupoIndice = 'Inflação oficial (IBGE)' | 'Contratos e aluguel (FGV)' | 'Outros';
export interface IndiceSpec { id: IndiceId; sgs: number; nome: string; curto: string; descricao: string; inicio: string; catalogUrl: string; grupo: GrupoIndice; fonte: string }

export const METODO_URL = 'https://www3.bcb.gov.br/CALCIDADAO/';
export const METODO = 'Calculadora do Cidadão (Banco Central do Brasil): produto dos fatores mensais (1 + taxa/100) do mês inicial ao mês final, inclusive.';

const sgsUrl = (n: number) => `https://www3.bcb.gov.br/sgspub/localizarseries/localizarSeries.do?method=prepararTela&codigoSelecionado=${n}`;
export const GRUPOS: GrupoIndice[] = ['Inflação oficial (IBGE)', 'Contratos e aluguel (FGV)', 'Outros'];

export const INDICES: Record<IndiceId, IndiceSpec> = {
  ipca: { id: 'ipca', sgs: 433, nome: 'IPCA (IBGE)', curto: 'IPCA', descricao: 'Índice Nacional de Preços ao Consumidor Amplo, variação mensal.', inicio: '01/01/1994', catalogUrl: sgsUrl(433), grupo: 'Inflação oficial (IBGE)', fonte: 'IBGE, via Banco Central (SGS 433)' },
  inpc: { id: 'inpc', sgs: 188, nome: 'INPC (IBGE)', curto: 'INPC', descricao: 'Índice Nacional de Preços ao Consumidor, variação mensal.', inicio: '01/01/1994', catalogUrl: sgsUrl(188), grupo: 'Inflação oficial (IBGE)', fonte: 'IBGE, via Banco Central (SGS 188)' },
  ipca15: { id: 'ipca15', sgs: 7478, nome: 'IPCA-15 (IBGE)', curto: 'IPCA-15', descricao: 'Índice Nacional de Preços ao Consumidor Amplo 15, prévia do IPCA, variação mensal.', inicio: '01/01/1994', catalogUrl: sgsUrl(7478), grupo: 'Inflação oficial (IBGE)', fonte: 'IBGE, via Banco Central (SGS 7478)' },
  igpm: { id: 'igpm', sgs: 189, nome: 'IGP-M (FGV)', curto: 'IGP-M', descricao: 'Índice Geral de Preços - Mercado, variação mensal; o índice mais usado em reajuste de aluguel.', inicio: '01/01/1989', catalogUrl: sgsUrl(189), grupo: 'Contratos e aluguel (FGV)', fonte: 'FGV IBRE, via Banco Central (SGS 189)' },
  igpdi: { id: 'igpdi', sgs: 190, nome: 'IGP-DI (FGV)', curto: 'IGP-DI', descricao: 'Índice Geral de Preços - Disponibilidade Interna, variação mensal.', inicio: '01/01/1944', catalogUrl: sgsUrl(190), grupo: 'Contratos e aluguel (FGV)', fonte: 'FGV IBRE, via Banco Central (SGS 190)' },
  incc: { id: 'incc', sgs: 192, nome: 'INCC (FGV)', curto: 'INCC', descricao: 'Índice Nacional de Custo da Construção, variação mensal; usado em contratos de obra e compra na planta.', inicio: '01/01/1944', catalogUrl: sgsUrl(192), grupo: 'Contratos e aluguel (FGV)', fonte: 'FGV IBRE, via Banco Central (SGS 192)' },
  ipcfipe: { id: 'ipcfipe', sgs: 193, nome: 'IPC-Fipe', curto: 'IPC-Fipe', descricao: 'Índice de Preços ao Consumidor da cidade de São Paulo, variação mensal.', inicio: '01/01/1944', catalogUrl: sgsUrl(193), grupo: 'Outros', fonte: 'Fipe, via Banco Central (SGS 193)' },
  selic: { id: 'selic', sgs: 4390, nome: 'Selic acumulada no mês (BCB)', curto: 'Selic', descricao: 'Taxa Selic acumulada no mês, a partir dos fatores diários.', inicio: '01/01/1994', catalogUrl: sgsUrl(4390), grupo: 'Outros', fonte: 'Banco Central do Brasil (SGS 4390)' },
};
export const INDICE_IDS = Object.keys(INDICES) as IndiceId[];
export const isIndiceId = (v: unknown): v is IndiceId => typeof v === 'string' && v in INDICES;

export const mesDe = (date: string) => date.slice(0, 7);

export interface CorrecaoEntrada { indice: IndiceId; valor: number; de: string; ate: string }
export interface LinhaMemoria { mes: string; taxa: number; fator: number; acumulado: number; valor: number }
export type CorrecaoResultado =
  | { ok: true; indice: IndiceId; valor: number; de: string; ate: string; meses: number; fator: number; percentual: number; corrigido: number; memoria: LinhaMemoria[]; metodo: string; metodo_url: string }
  | { ok: false; erro: string; faltam?: string[] };

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Produto dos fatores mensais do mês inicial ao final, inclusive. Nada é interpolado: mês ausente é erro. */
export function corrigir(entrada: CorrecaoEntrada, pontos: SeriesPoint[]): CorrecaoResultado {
  const { indice, valor, de, ate } = entrada;
  if (!isIndiceId(indice)) return { ok: false, erro: 'Índice inválido: use um dos índices disponíveis.' };
  if (!Number.isFinite(valor) || valor <= 0) return { ok: false, erro: 'Informe um valor maior que zero.' };
  if (!MES.test(de) || !MES.test(ate)) return { ok: false, erro: 'Datas no formato AAAA-MM.' };
  if (de > ate) return { ok: false, erro: 'O mês inicial precisa ser igual ou anterior ao mês final.' };
  const porMes = new Map(pontos.map(p => [mesDe(p.date), p.value]));
  const memoria: LinhaMemoria[] = [];
  const faltam: string[] = [];
  let fator = 1;
  const d = new Date(`${de}-01T00:00:00Z`);
  for (let m = de; m <= ate; d.setUTCMonth(d.getUTCMonth() + 1), m = d.toISOString().slice(0, 7)) {
    const taxa = porMes.get(m);
    if (taxa === undefined || !Number.isFinite(taxa)) { faltam.push(m); continue; }
    const f = 1 + taxa / 100;
    fator *= f;
    memoria.push({ mes: m, taxa, fator: f, acumulado: fator, valor: valor * fator });
  }
  if (faltam.length) return { ok: false, erro: `Sem taxa publicada para ${faltam.slice(0, 3).join(', ')}${faltam.length > 3 ? ` e mais ${faltam.length - 3}` : ''}. Escolha um período coberto pela série.`, faltam };
  return { ok: true, indice, valor, de, ate, meses: memoria.length, fator, percentual: (fator - 1) * 100, corrigido: valor * fator, memoria, metodo: METODO, metodo_url: METODO_URL };
}

export function csvMemoria(r: Extract<CorrecaoResultado, { ok: true }>): string {
  const linhas = ['mes;taxa_pct;fator_mes;fator_acumulado;valor'];
  for (const l of r.memoria) linhas.push([l.mes, l.taxa.toFixed(2), l.fator.toFixed(8), l.acumulado.toFixed(8), l.valor.toFixed(2)].join(';').replace(/\./g, ','));
  linhas.push(`# ${INDICES[r.indice].nome} · SGS ${INDICES[r.indice].sgs} · ${r.de} a ${r.ate} · fator ${r.fator.toFixed(8).replace('.', ',')} · ${METODO}`);
  return linhas.join('\n') + '\n';
}

/** Acumulado de 12 meses de uma série mensal (% a.m.) até o último mês (ou até `ateMes`, se anterior), ou null se faltar mês. */
export function acumulado12(pontos: SeriesPoint[], ateMes?: string): { pct: number; ate: string } | null {
  const ult = pontos.at(-1); if (!ult) return null;
  const ate = ateMes && ateMes < mesDe(ult.date) ? ateMes : mesDe(ult.date); const d = new Date(`${ate}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 11);
  const r = corrigir({ indice: 'ipca', valor: 100, de: d.toISOString().slice(0, 7), ate }, pontos);
  return r.ok ? { pct: r.percentual, ate } : null;
}

/** Juros reais pela equação de Fisher: ((1 + i) / (1 + π) − 1), com i e π em % no mesmo período. */
export function jurosReais(nominalPct: number, inflacaoPct: number): number {
  return ((1 + nominalPct / 100) / (1 + inflacaoPct / 100) - 1) * 100;
}

/** Reajuste de aluguel (Lei do Inquilinato, Lei 8.245/1991): índice do contrato acumulado nos 12 meses anteriores ao mês do aniversário. Devolve o par de meses [de, ate]. */
export function periodoAniversario(aniversario: string): { de: string; ate: string } | null {
  if (!MES.test(aniversario)) return null;
  const d = new Date(`${aniversario}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1); const ate = d.toISOString().slice(0, 7);
  d.setUTCMonth(d.getUTCMonth() - 11); const de = d.toISOString().slice(0, 7);
  return { de, ate };
}
