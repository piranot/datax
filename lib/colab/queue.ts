/**
 * Fila de jobs Colab no estado do DATAX (`DATAX_DATA_DIR`):
 *   colab-jobs/outbox/<jobId>.job.json   jobs pendentes (saem para o Colab)
 *   colab-jobs/ledger/<jobId>.meta.json  situação de cada job
 *   colab-batches/<metodoId>/<jobId>.json + latest.json   resultado promovido (último bom)
 * Retorno passa por staging → checks → promoção (`submeter`); falha de checks = quarentena, 0 retentativas.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getDataDir } from '@/lib/data/env';
import { submeter } from '@/lib/qualidade';
import type { Resultado } from '@/lib/qualidade/regras';
import { CONTRATOS_BATCH_COLAB } from '@/lib/math/catalog-contracts';
import {
  METODOS_COLAB_IDS, PROTOCOLO_COLAB, confinarCaminho, sha256Canonico,
  type MapaContratosColab, type MetodoColabId, type PacoteRetornoColab, type PacoteTrabalhoColab,
} from '@/lib/colab/protocol';
import { validarIdentidadeColab, validarRetornoColab } from '@/lib/colab/validators';

export const POLITICA_RETRY_MINUTOS = [15, 60, 240] as const;
export const MAX_TENTATIVAS_COLAB = 3;
export const TTL_JOB_COLAB_HORAS = 24;
const DATASET = 'colab-batches';
const ID_JOB = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export type StatusLedgerColab = 'pendente' | 'retentativa_agendada' | 'promovido' | 'quarentena' | 'esgotado';
export interface LedgerColab {
  jobId: string; metodoId: MetodoColabId; competencia: string; status: StatusLedgerColab;
  tentativa: number; maxTentativas: number; ttlHoras: number;
  criadoEm: string; expiraEm: string; atualizadoEm: string; sha256Entrada: string;
  proximaTentativaEm?: string; sha256Saida?: string; motivo?: string;
}
export type AcaoIngestao = 'promovido' | 'ja-promovido' | 'retentativa-agendada' | 'quarentena' | 'esgotado';
export interface ResultadoIngestao { acao: AcaoIngestao; promovido: boolean; jobId: string; checks: Resultado[]; proximaTentativaEm?: string }

const dirOutbox = (d: string) => path.join(d, 'colab-jobs', 'outbox');
const dirLedger = (d: string) => path.join(d, 'colab-jobs', 'ledger');
const dirBatch = (d: string, m: MetodoColabId) => path.join(d, 'colab-batches', m);

function validarJobId(jobId: unknown): string {
  if (typeof jobId !== 'string' || !ID_JOB.test(jobId) || jobId.includes('..')) throw new Error(`jobId inválido: ${String(jobId).slice(0, 80)}`);
  return jobId;
}
function validarMetodo(m: unknown): MetodoColabId {
  if (!METODOS_COLAB_IDS.includes(m as MetodoColabId)) throw new Error(`metodoId desconhecido: ${String(m).slice(0, 80)}`);
  return m as MetodoColabId;
}
const arqJob = (d: string, jobId: string) => confinarCaminho(dirOutbox(d), `${validarJobId(jobId)}.job.json`);
const arqLedger = (d: string, jobId: string) => confinarCaminho(dirLedger(d), `${validarJobId(jobId)}.meta.json`);
const arqBatch = (d: string, m: MetodoColabId, nome: string) => confinarCaminho(dirBatch(d, m), nome);

async function gravarAtomico(file: string, data: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try { await writeFile(tmp, JSON.stringify(data, null, 2) + '\n'); await rename(tmp, file); }
  catch (e) { await rm(tmp, { force: true }); throw e; }
}
async function lerJson<T>(file: string): Promise<T | null> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return null; }
}
const somarMin = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);
const somarHoras = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000);

// Ingestão e reconciliação mexem no mesmo ledger: serializa no processo.
let fila: Promise<unknown> = Promise.resolve();
function exclusivo<T>(work: () => Promise<T>): Promise<T> { const p = fila.then(work, work); fila = p.catch(() => undefined); return p; }

export async function exportarJobColab<M extends MetodoColabId>(opts: { metodoId: M; competencia: string; entrada: MapaContratosColab[M]['entrada']; jobId?: string; ttlHoras?: number; dataDir?: string; now?: Date }): Promise<{ job: PacoteTrabalhoColab<M>; arquivoJob: string }> {
  const dataDir = opts.dataDir ?? getDataDir();
  const now = opts.now ?? new Date();
  validarMetodo(opts.metodoId);
  if (typeof opts.competencia !== 'string' || !opts.competencia.trim() || opts.competencia.length > 64) throw new Error('competencia inválida');
  const ttl = opts.ttlHoras ?? TTL_JOB_COLAB_HORAS;
  if (!(Number.isFinite(ttl) && ttl > 0)) throw new Error('ttlHoras inválido');
  const ficha = CONTRATOS_BATCH_COLAB.find((f) => f.id === opts.metodoId);
  if (!ficha) throw new Error(`sem ficha de contrato para ${opts.metodoId}`);
  const sha256Entrada = sha256Canonico(opts.entrada);
  const jobId = validarJobId(opts.jobId ?? `${opts.metodoId}-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${sha256Entrada.slice(0, 8)}-${randomBytes(3).toString('hex')}`);
  if (await lerJson(arqLedger(dataDir, jobId))) throw new Error(`jobId já existe: ${jobId}`);
  const job: PacoteTrabalhoColab<M> = {
    protocolo: PROTOCOLO_COLAB, jobId, metodoId: opts.metodoId, versaoContrato: ficha.versao, competencia: opts.competencia,
    criadoEm: now.toISOString(), expiraEm: somarHoras(now, ttl).toISOString(), tentativa: 0, maxTentativas: MAX_TENTATIVAS_COLAB, sha256Entrada, entrada: opts.entrada,
  };
  const arquivoJob = arqJob(dataDir, jobId);
  await gravarAtomico(arquivoJob, job);
  const meta: LedgerColab = { jobId, metodoId: job.metodoId, competencia: job.competencia, status: 'pendente', tentativa: 0, maxTentativas: job.maxTentativas, ttlHoras: ttl, criadoEm: job.criadoEm, expiraEm: job.expiraEm, atualizadoEm: now.toISOString(), sha256Entrada };
  await gravarAtomico(arqLedger(dataDir, jobId), meta);
  return { job, arquivoJob };
}

async function atualizarLedger(dataDir: string, jobId: string, mudancas: Partial<LedgerColab>, now: Date) {
  const atual = await lerJson<LedgerColab>(arqLedger(dataDir, jobId));
  if (!atual) return;
  await gravarAtomico(arqLedger(dataDir, jobId), { ...atual, ...mudancas, atualizadoEm: now.toISOString() });
}

/** Política 15 → 60 → 240 min; `tentativa` conta retentativas já agendadas. Esgotou: quarentena definitiva. */
async function agendarOuEsgotar(job: PacoteTrabalhoColab<MetodoColabId>, ledger: LedgerColab | null, motivo: string, dataDir: string, now: Date, payload: unknown): Promise<ResultadoIngestao> {
  if (job.tentativa < job.maxTentativas) {
    job.tentativa += 1;
    const proxima = somarMin(now, POLITICA_RETRY_MINUTOS[Math.min(job.tentativa, POLITICA_RETRY_MINUTOS.length) - 1]);
    job.expiraEm = somarHoras(proxima, ledger?.ttlHoras ?? TTL_JOB_COLAB_HORAS).toISOString();
    await gravarAtomico(arqJob(dataDir, job.jobId), job);
    await atualizarLedger(dataDir, job.jobId, { status: 'retentativa_agendada', tentativa: job.tentativa, expiraEm: job.expiraEm, proximaTentativaEm: proxima.toISOString(), motivo }, now);
    return { acao: 'retentativa-agendada', promovido: false, jobId: job.jobId, checks: [], proximaTentativaEm: proxima.toISOString() };
  }
  const checks: Resultado[] = [{ check: 'retentativas', ok: false, detalhe: `esgotadas após ${job.maxTentativas} retentativas (15m → 60m → 240m): ${motivo}` }];
  await submeter({ dataset: DATASET, item: `${job.metodoId}-${job.jobId}`, payload, checks, promover: async () => {}, dataDir, now });
  await rm(arqJob(dataDir, job.jobId), { force: true });
  await atualizarLedger(dataDir, job.jobId, { status: 'esgotado', motivo }, now);
  return { acao: 'esgotado', promovido: false, jobId: job.jobId, checks };
}

async function quarentenaSemJob(retorno: unknown, jobId: string, metodoId: string, detalhe: string, dataDir: string, now: Date): Promise<ResultadoIngestao> {
  const checks: Resultado[] = [{ check: 'job', ok: false, detalhe }];
  await submeter({ dataset: DATASET, item: `${metodoId || 'desconhecido'}-${jobId || 'sem-job'}`, payload: retorno, checks, promover: async () => {}, dataDir, now });
  return { acao: 'quarentena', promovido: false, jobId, checks };
}

export async function ingerirRetornoColab<M extends MetodoColabId>(retorno: PacoteRetornoColab<M>, opts: { dataDir?: string; segredoHmac?: string; now?: Date } = {}): Promise<ResultadoIngestao> {
  const dataDir = opts.dataDir ?? getDataDir();
  const now = opts.now ?? new Date();
  return exclusivo(async () => {
    const jobId = typeof retorno?.jobId === 'string' && ID_JOB.test(retorno.jobId) && !retorno.jobId.includes('..') ? retorno.jobId : '';
    const metodo = METODOS_COLAB_IDS.includes(retorno?.metodoId) ? retorno.metodoId : '';
    if (!jobId || !metodo) return quarentenaSemJob(retorno, jobId, metodo, 'jobId ou metodoId inválido no retorno', dataDir, now);

    const ledger = await lerJson<LedgerColab>(arqLedger(dataDir, jobId));
    if (ledger?.status === 'promovido' && typeof retorno.sha256Saida === 'string' && ledger.sha256Saida === retorno.sha256Saida) {
      return { acao: 'ja-promovido', promovido: true, jobId, checks: [] };
    }
    const job = await lerJson<PacoteTrabalhoColab<MetodoColabId>>(arqJob(dataDir, jobId));
    if (!job || job.jobId !== jobId) return quarentenaSemJob(retorno, jobId, metodo, 'job não está pendente (já promovido com outro resultado, esgotado ou inexistente)', dataDir, now);

    const hmacOpts = { segredoHmac: opts.segredoHmac };
    if (retorno.statusExecucao === 'erro' && retorno.erroRemoto?.transiente === true && validarIdentidadeColab(job, retorno as never, hmacOpts).every((c) => c.ok)) {
      return agendarOuEsgotar(job, ledger, `${retorno.erroRemoto.codigo}: ${retorno.erroRemoto.mensagem}`, dataDir, now, retorno);
    }

    const checks = validarRetornoColab(job, retorno as never, hmacOpts);
    const item = `${job.metodoId}-${jobId}`;
    const r = await submeter({
      dataset: DATASET, item, payload: retorno, checks, dataDir, now,
      promover: async () => {
        await gravarAtomico(arqBatch(dataDir, job.metodoId, `${jobId}.json`), retorno);
        await gravarAtomico(arqBatch(dataDir, job.metodoId, 'latest.json'), retorno);
        await rm(arqJob(dataDir, jobId), { force: true });
        await atualizarLedger(dataDir, jobId, { status: 'promovido', sha256Saida: retorno.sha256Saida ?? undefined, proximaTentativaEm: undefined, motivo: undefined }, now);
      },
    });
    if (r.promovido) return { acao: 'promovido', promovido: true, jobId, checks };
    await atualizarLedger(dataDir, jobId, { status: 'quarentena', motivo: checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detalhe ?? ''}`).join('; ').slice(0, 500) }, now);
    return { acao: 'quarentena', promovido: false, jobId, checks };
  });
}

/** Jobs pendentes/agendados com `expiraEm <= now` (Colab não respondeu): mesma política 15m → 60m → 240m → esgotado. */
export async function reconciliarTimeoutsColab(opts: { dataDir?: string; now?: Date } = {}): Promise<{ reagendados: string[]; esgotados: string[] }> {
  const dataDir = opts.dataDir ?? getDataDir();
  const now = opts.now ?? new Date();
  return exclusivo(async () => {
    const out = { reagendados: [] as string[], esgotados: [] as string[] };
    let nomes: string[] = [];
    try { nomes = (await readdir(dirLedger(dataDir))).filter((n) => n.endsWith('.meta.json')).sort(); } catch { return out; }
    for (const nome of nomes) {
      const ledger = await lerJson<LedgerColab>(confinarCaminho(dirLedger(dataDir), nome));
      if (!ledger || (ledger.status !== 'pendente' && ledger.status !== 'retentativa_agendada')) continue;
      if (!(Date.parse(ledger.expiraEm) <= now.getTime())) continue;
      const job = await lerJson<PacoteTrabalhoColab<MetodoColabId>>(arqJob(dataDir, ledger.jobId));
      if (!job) continue;
      const r = await agendarOuEsgotar(job, ledger, `timeout: sem retorno do Colab até ${ledger.expiraEm}`, dataDir, now, { jobId: job.jobId, metodoId: job.metodoId, motivo: 'timeout', ledger });
      (r.acao === 'esgotado' ? out.esgotados : out.reagendados).push(ledger.jobId);
    }
    return out;
  });
}

export async function lerResultadoPromovidoColab<M extends MetodoColabId>(metodoId: M, dataDir: string = getDataDir()): Promise<PacoteRetornoColab<M> | null> {
  validarMetodo(metodoId);
  return lerJson<PacoteRetornoColab<M>>(arqBatch(dataDir, metodoId, 'latest.json'));
}
