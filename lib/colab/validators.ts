import type { Resultado } from '@/lib/qualidade/regras';
import {
  PROTOCOLO_COLAB, sha256Canonico, verificarAssinaturaColab,
  type MapaContratosColab, type MetodoColabId, type PacoteRetornoColab, type PacoteTrabalhoColab,
} from '@/lib/colab/protocol';

const ok = (check: string): Resultado => ({ check, ok: true });
const falha = (check: string, detalhe: string): Resultado => ({ check, ok: false, detalhe });
const res = (check: string, problemas: string[]): Resultado => (problemas.length ? falha(check, problemas.slice(0, 5).join('; ')) : ok(check));
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const emFaixa = (x: unknown, lo: number, hi: number): boolean => fin(x) && x >= lo && x <= hi;
const TOL = 1e-4;

/** Primeiro NaN/Infinity encontrado (caminho), ou null. */
function acharNaoFinito(v: unknown, caminho = 'saida', prof = 0): string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${caminho}=${String(v)}`;
  if (prof > 64 || v === null || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) { const r = acharNaoFinito(x, `${caminho}.${k}`, prof + 1); if (r) return r; }
  return null;
}

type Entrada<M extends MetodoColabId> = MapaContratosColab[M]['entrada'];
type Saida<M extends MetodoColabId> = MapaContratosColab[M]['saida'];

function inferenciaEcologica(_e: Entrada<'inferencia-ecologica'>, s: Saida<'inferencia-ecologica'>): Resultado[] {
  const est = Array.isArray(s.estimativas) ? s.estimativas : [];
  const faixa: string[] = [], ordem: string[] = [];
  for (const x of est) {
    for (const c of ['proporcao', 'inferior', 'superior'] as const) if (!emFaixa(x?.[c], 0, 1)) faixa.push(`${x?.grupo}.${c}=${String(x?.[c])}`);
    if (!(x?.inferior <= x?.proporcao && x?.proporcao <= x?.superior)) ordem.push(`${x?.grupo}: ${x?.inferior} <= ${x?.proporcao} <= ${x?.superior}`);
  }
  return [
    est.length > 0 ? ok('estimativas') : falha('estimativas', 'lista vazia'),
    res('faixa-0-1', faixa), res('intervalo-coerente', ordem),
    typeof s.avisoFalaciaEcologica === 'string' && s.avisoFalaciaEcologica.trim().length > 0 ? ok('aviso-falacia-ecologica') : falha('aviso-falacia-ecologica', 'aviso ausente'),
    s.metodo === 'king-ei' || s.metodo === 'goodman' ? ok('metodo') : falha('metodo', `método inválido: ${String(s.metodo)}`),
  ];
}

function ivsIdhm(_e: Entrada<'ivs-idhm'>, s: Saida<'ivs-idhm'>): Resultado[] {
  const d = s.ivsDimensoes, h = s.idhmDimensoes;
  const ivsV = [s.ivs, d?.infraestruturaUrbana, d?.capitalHumano, d?.rendaTrabalho];
  const idhmV = [s.idhm, h?.longevidade, h?.educacao, h?.renda];
  const pIvs: string[] = [], pIdhm: string[] = [];
  if (!ivsV.every((x) => emFaixa(x, 0, 1))) pIvs.push('IVS ou dimensão fora de [0, 1]');
  else if (Math.abs(s.ivs - (d.infraestruturaUrbana + d.capitalHumano + d.rendaTrabalho) / 3) > TOL) pIvs.push('IVS ≠ média aritmética das 3 dimensões');
  if (!idhmV.every((x) => fin(x) && x > 0 && x <= 1)) pIdhm.push('IDHM ou dimensão fora de (0, 1]');
  else if (Math.abs(s.idhm - Math.cbrt(h.longevidade * h.educacao * h.renda)) > TOL) pIdhm.push('IDHM ≠ média geométrica das 3 dimensões');
  return [res('ivs-media-aritmetica', pIvs), res('idhm-media-geometrica', pIdhm)];
}

function x13(e: Entrada<'x13-arima-seats'>, s: Saida<'x13-arima-seats'>): Resultado[] {
  const des = Array.isArray(s.dessazonalizada) ? s.dessazonalizada : [];
  const tam = des.length === e.serie.length;
  const datas = tam && des.every((p, i) => p?.data === e.serie[i].data);
  return [
    tam ? ok('tamanho-serie') : falha('tamanho-serie', `${des.length} pontos, esperado ${e.serie.length}`),
    datas ? ok('datas-identicas') : falha('datas-identicas', 'datas diferem da entrada ou fora de ordem'),
    Array.isArray(s.fatoresSazonais) && s.fatoresSazonais.length === e.periodo ? ok('fatores-sazonais') : falha('fatores-sazonais', `esperado ${e.periodo} fatores`),
    fin(s.qualidadeQ) && s.qualidadeQ >= 0 ? ok('qualidade-q') : falha('qualidade-q', `Q inválido: ${String(s.qualidadeQ)}`),
    typeof s.modeloArima === 'string' && s.modeloArima.trim().length > 0 ? ok('modelo-arima') : falha('modelo-arima', 'modelo ausente'),
  ];
}

function spi(e: Entrada<'spi-etccdi'>, s: Saida<'spi-etccdi'>): Resultado[] {
  const lista = Array.isArray(s.spi) ? s.spi : [];
  const tam = lista.length === e.chuvaMensalMm.length;
  const lacunas: string[] = [], faixa: string[] = [];
  if (tam) {
    e.chuvaMensalMm.forEach((m, i) => {
      const x = lista[i];
      if (x?.mes !== m.mes) lacunas.push(`posição ${i}: mês ${String(x?.mes)} ≠ ${m.mes}`);
      if (m.mm === null && x?.valor !== null) lacunas.push(`${m.mes}: lacuna virou ${String(x?.valor)}`);
      if (x?.valor !== null && !emFaixa(x?.valor, -6, 6)) faixa.push(`${m.mes}=${String(x?.valor)}`);
    });
  }
  return [tam ? ok('tamanho-serie') : falha('tamanho-serie', `${lista.length} meses, esperado ${e.chuvaMensalMm.length}`), res('lacuna-nunca-zero', lacunas), res('faixa-spi', faixa)];
}

function dinamismo(e: Entrada<'dinamismo-economico'>, s: Saida<'dinamismo-economico'>): Resultado[] {
  const p: string[] = [];
  if (!(fin(e.empresasAtivas) && e.empresasAtivas > 0)) return [falha('empresas-ativas', 'empresasAtivas deve ser > 0')];
  if (!(fin(s.natalidadePct) && s.natalidadePct >= 0)) p.push('natalidadePct < 0 ou inválida');
  if (!(fin(s.mortalidadePct) && s.mortalidadePct >= 0)) p.push('mortalidadePct < 0 ou inválida');
  if (s.saldoLiquido !== e.empresasAbertas - e.empresasFechadas) p.push('saldoLiquido ≠ abertas − fechadas');
  if (!(Math.abs(s.natalidadePct - (e.empresasAbertas / e.empresasAtivas) * 100) <= TOL)) p.push('natalidadePct ≠ abertas ÷ ativas × 100');
  if (!(Math.abs(s.mortalidadePct - (e.empresasFechadas / e.empresasAtivas) * 100) <= TOL)) p.push('mortalidadePct ≠ fechadas ÷ ativas × 100');
  return [res('dinamismo-formulas', p)];
}

function cidades(e: Entrada<'cidades-similares'>, s: Saida<'cidades-similares'>): Resultado[] {
  const codigos = e.municipios.map((m) => m.codigo);
  const validos = new Set(codigos);
  const grupos = Array.isArray(s.grupos) ? s.grupos : [];
  const vistos = new Set<string>(), duplicados: string[] = [], desconhecidos: string[] = [];
  for (const g of grupos) for (const c of Array.isArray(g?.municipios) ? g.municipios : []) {
    if (!validos.has(c)) desconhecidos.push(c); else if (vistos.has(c)) duplicados.push(c); else vistos.add(c);
  }
  const omitidos = codigos.filter((c) => !vistos.has(c));
  const viz: string[] = [];
  for (const [c, lista] of Object.entries(s.vizinhos ?? {})) {
    if (!validos.has(c)) { viz.push(`chave inválida ${c}`); continue; }
    if (!Array.isArray(lista)) { viz.push(`${c}: lista inválida`); continue; }
    if (lista.length > 10) viz.push(`${c}: mais de 10 vizinhos`);
    for (const v of lista) { if (!validos.has(v)) viz.push(`${c}: vizinho inválido ${v}`); else if (v === c) viz.push(`${c}: auto-inclusão`); }
  }
  const d = Array.isArray(s.distanciasWard) ? s.distanciasWard : [];
  const dist = d.every((x, i) => fin(x) && x >= 0 && (i === 0 || x >= d[i - 1] - 1e-12));
  return [
    grupos.length === e.k ? ok('numero-grupos') : falha('numero-grupos', `${grupos.length} grupos, esperado k=${e.k}`),
    res('particao-disjunta', [...duplicados.map((c) => `duplicado ${c}`), ...omitidos.map((c) => `omitido ${c}`), ...desconhecidos.map((c) => `desconhecido ${c}`)]),
    res('vizinhos', viz),
    dist ? ok('distancias-ward') : falha('distancias-ward', 'distâncias negativas, inválidas ou decrescentes'),
  ];
}

function capacidadeSaude(e: Entrada<'capacidade-saude'>, s: Saida<'capacidade-saude'>): Resultado[] {
  if (!(fin(e.populacao) && e.populacao > 0)) return [falha('populacao', 'população deve ser > 0')];
  const p: string[] = [];
  if (!(Math.abs(s.leitosPorMilHab - (e.leitosSus / e.populacao) * 1000) <= TOL)) p.push('leitosPorMilHab ≠ leitosSus ÷ população × 1000');
  if (!(Math.abs(s.medicosPorMilHab - (e.medicos / e.populacao) * 1000) <= TOL)) p.push('medicosPorMilHab ≠ médicos ÷ população × 1000');
  return [res('capacidade-formulas', p)];
}

const POR_CONTRATO: Record<MetodoColabId, (e: never, s: never) => Resultado[]> = {
  'inferencia-ecologica': inferenciaEcologica, 'ivs-idhm': ivsIdhm, 'x13-arima-seats': x13, 'spi-etccdi': spi,
  'dinamismo-economico': dinamismo, 'cidades-similares': cidades, 'capacidade-saude': capacidadeSaude,
};

/** Checks de identidade (protocolo, job, método, hash de entrada e HMAC) — usados também para aceitar um erro transiente. */
export function validarIdentidadeColab<M extends MetodoColabId>(job: PacoteTrabalhoColab<M>, retorno: PacoteRetornoColab<M>, opcoes: { segredoHmac?: string } = {}): Resultado[] {
  const r: Resultado[] = [];
  const p: string[] = [];
  if (retorno.protocolo !== PROTOCOLO_COLAB) p.push(`protocolo ${String(retorno.protocolo)}`);
  if (retorno.jobId !== job.jobId) p.push('jobId difere');
  if (retorno.metodoId !== job.metodoId) p.push('metodoId difere');
  if (retorno.versaoContrato !== job.versaoContrato) p.push('versaoContrato difere');
  r.push(res('identidade', p));
  r.push(retorno.sha256Entrada === job.sha256Entrada ? ok('hash-entrada') : falha('hash-entrada', 'sha256Entrada difere do job exportado'));
  const segredo = opcoes.segredoHmac ?? process.env.DATAX_COLAB_HMAC_SECRET;
  if (segredo) r.push(verificarAssinaturaColab(retorno, segredo) ? ok('assinatura-hmac') : falha('assinatura-hmac', 'HMAC ausente ou inválido'));
  return r;
}

export function validarRetornoColab<M extends MetodoColabId>(job: PacoteTrabalhoColab<M>, retorno: PacoteRetornoColab<M>, opcoes: { segredoHmac?: string } = {}): Resultado[] {
  const r: Resultado[] = [];
  const env: string[] = [];
  if (retorno.protocolo !== PROTOCOLO_COLAB) env.push(`protocolo ${String(retorno.protocolo)}`);
  if (retorno.jobId !== job.jobId) env.push('jobId difere');
  if (retorno.metodoId !== job.metodoId) env.push('metodoId difere');
  if (retorno.versaoContrato !== job.versaoContrato) env.push('versaoContrato difere');
  if (retorno.statusExecucao !== 'concluido') env.push(`statusExecucao=${String(retorno.statusExecucao)}${retorno.erroRemoto ? ` (${retorno.erroRemoto.codigo}: ${retorno.erroRemoto.mensagem})` : ''}`);
  if (retorno.saida === null || retorno.saida === undefined || typeof retorno.saida !== 'object') env.push('saida ausente');
  r.push(res('envelope', env));
  r.push(retorno.sha256Entrada === job.sha256Entrada ? ok('hash-entrada') : falha('hash-entrada', 'sha256Entrada difere do job exportado'));
  let hashOk = false;
  try { hashOk = retorno.saida != null && retorno.sha256Saida === sha256Canonico(retorno.saida); } catch { /* inválido */ }
  r.push(hashOk ? ok('hash-saida') : falha('hash-saida', 'sha256Saida ausente ou não corresponde à saída'));
  const segredo = opcoes.segredoHmac ?? process.env.DATAX_COLAB_HMAC_SECRET;
  if (segredo) r.push(verificarAssinaturaColab(retorno, segredo) ? ok('assinatura-hmac') : falha('assinatura-hmac', 'HMAC ausente ou inválido'));
  if (retorno.saida == null || typeof retorno.saida !== 'object') return r;
  const nf = acharNaoFinito(retorno.saida);
  r.push(nf ? falha('sem-nan', `valor não finito: ${nf}`) : ok('sem-nan'));
  const fn = POR_CONTRATO[job.metodoId];
  if (!fn) { r.push(falha('contrato', `método desconhecido: ${String(job.metodoId)}`)); return r; }
  try { r.push(...fn(job.entrada as never, retorno.saida as never)); }
  catch (e) { r.push(falha('dominio-matematico', `saída fora do contrato: ${(e as Error).message}`)); }
  return r;
}
