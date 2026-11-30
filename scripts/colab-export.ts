import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { exportarJobColab, METODOS_COLAB_IDS, type MetodoColabId } from '@/lib/colab';
import { getDataDir } from '@/lib/data/env';

// Uso: npm run colab:export -- --metodo <id> --competencia <str> --entrada <arquivo.json> [--data-dir <dir>]
// Grava colab-jobs/outbox/<jobId>.job.json (atômico) e inicia o ledger; levar a outbox ao Colab (Drive) e rodar o notebook.
const args = process.argv.slice(2);
const val = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const metodo = val('--metodo'), competencia = val('--competencia'), entrada = val('--entrada'), dataDir = val('--data-dir');
if (!metodo || !competencia || !entrada || !METODOS_COLAB_IDS.includes(metodo as MetodoColabId)) {
  console.error(`Uso: --metodo <${METODOS_COLAB_IDS.join('|')}> --competencia <str> --entrada <arquivo.json> [--data-dir <dir>]`);
  process.exit(2);
}
async function main() {
  const json = JSON.parse(await readFile(path.resolve(entrada!), 'utf8')) as never;
  const { job, arquivoJob } = await exportarJobColab({ metodoId: metodo as MetodoColabId, competencia: competencia!, entrada: json, dataDir: dataDir ? path.resolve(dataDir) : getDataDir() });
  console.log(JSON.stringify({ jobId: job.jobId, metodoId: job.metodoId, expiraEm: job.expiraEm, sha256Entrada: job.sha256Entrada, arquivoJob }));
}
main().then(() => process.exit(0), (e) => { console.error((e as Error).message); process.exit(1); });
