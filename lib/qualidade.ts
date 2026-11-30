/**
 * Pipeline público de qualidade: staging → checks → promoção (ou quarentena), sempre com `tmp + rename`.
 *   <dataDir>/staging/<dataset>/<item>.json      candidato em avaliação
 *   <dataDir>/quarentena/<dataset>/<item>.json   candidato reprovado (última versão boa permanece intacta)
 *   <dataDir>/qualidade/estado.json              último status por dataset
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getDataDir } from '@/lib/data/env';
import type { Resultado } from '@/lib/qualidade/regras';

export type { Resultado } from '@/lib/qualidade/regras';

export interface EntradaSubmissao {
  dataset: string;
  item: string;
  payload: unknown;
  checks: Resultado[];
  /** Executada apenas se todos os checks passarem; se lançar, o item vai para quarentena. */
  promover: () => Promise<void>;
  dataDir?: string;
  now?: Date;
}
export interface ResultadoSubmissao { promovido: boolean; checks: Resultado[] }
export interface EstadoQualidade {
  datasets: Record<string, { status: 'ok' | 'quarentena'; item: string; atualizadoEm: string; falhas: string[]; ultimoPromovidoEm?: string; ultimoItemPromovido?: string }>;
}

const seguro = (s: string) => (String(s).replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '_').slice(0, 200)) || 'item';

async function gravarAtomico(file: string, data: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try { await writeFile(tmp, JSON.stringify(data, null, 2) + '\n'); await rename(tmp, file); }
  catch (e) { await rm(tmp, { force: true }); throw e; }
}

let fila: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> { const p = fila.then(work, work); fila = p.catch(() => undefined); return p; }

export async function lerEstadoQualidade(dataDir: string = getDataDir()): Promise<EstadoQualidade> {
  try { return JSON.parse(await readFile(path.join(dataDir, 'qualidade', 'estado.json'), 'utf8')) as EstadoQualidade; }
  catch { return { datasets: {} }; }
}

export function submeter(e: EntradaSubmissao): Promise<ResultadoSubmissao> {
  const dataDir = e.dataDir ?? getDataDir();
  const agora = (e.now ?? new Date()).toISOString();
  const item = seguro(e.item);
  const dataset = seguro(e.dataset);
  return serial(async () => {
    const staging = path.join(dataDir, 'staging', dataset, `${item}.json`);
    await gravarAtomico(staging, e.payload ?? null);
    const checks = [...e.checks];
    let promovido = checks.every((c) => c.ok);
    if (promovido) {
      try { await e.promover(); }
      catch (err) { promovido = false; checks.push({ check: 'promocao', ok: false, detalhe: String((err as Error)?.message ?? err).slice(0, 300) }); }
    }
    if (!promovido) await gravarAtomico(path.join(dataDir, 'quarentena', dataset, `${item}.json`), { item, quarentenadoEm: agora, checks, payload: e.payload ?? null });
    await rm(staging, { force: true });

    const estado = await lerEstadoQualidade(dataDir);
    const anterior = estado.datasets[dataset];
    estado.datasets[dataset] = {
      status: promovido ? 'ok' : 'quarentena', item, atualizadoEm: agora,
      falhas: checks.filter((c) => !c.ok).map((c) => c.check),
      ultimoPromovidoEm: promovido ? agora : anterior?.ultimoPromovidoEm,
      ultimoItemPromovido: promovido ? item : anterior?.ultimoItemPromovido,
    };
    await gravarAtomico(path.join(dataDir, 'qualidade', 'estado.json'), estado);
    return { promovido, checks };
  });
}
