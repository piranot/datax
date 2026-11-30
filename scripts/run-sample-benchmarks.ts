import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { validarRetornoColab, type PacoteRetornoColab, type PacoteTrabalhoColab, type MetodoColabId } from '@/lib/colab';

// Uso: npm run demo:colab — executa os 7 jobs de datasets/samples pelo runner Python, valida cada retorno e limpa o temporário.
const run = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AMOSTRAS = path.join(RAIZ, 'datasets', 'samples');
const RUNNER = path.join(RAIZ, 'colab', 'datax_colab_runner.py');

async function main(): Promise<number> {
  const arquivos = (await readdir(AMOSTRAS)).filter((f) => /^0\d-.*\.job\.json$/.test(f)).sort();
  if (arquivos.length === 0) { console.error('nenhum job em datasets/samples'); return 1; }
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'datax-demo-'));
  const linhas: string[][] = [['arquivo', 'método', 'execução', 'checks', 'ms']];
  let falhas = 0;
  try {
    for (const nome of arquivos) {
      const job = JSON.parse(await readFile(path.join(AMOSTRAS, nome), 'utf8')) as PacoteTrabalhoColab<MetodoColabId>;
      await run('python3', [RUNNER, '--in', path.join(AMOSTRAS, nome), '--out', tmp, '--ambiente', 'local-batch'], { cwd: RAIZ }).catch((e) => { if (!e.stdout) throw e; });
      const ret = JSON.parse(await readFile(path.join(tmp, `${job.jobId}.result.json`), 'utf8')) as PacoteRetornoColab<MetodoColabId>;
      const checks = validarRetornoColab(job, ret as never);
      const ok = checks.filter((c) => c.ok).length;
      if (ret.statusExecucao !== 'concluido' || ok !== checks.length) falhas++;
      linhas.push([nome, job.metodoId, ret.statusExecucao, `${ok}/${checks.length}`, String(ret.telemetria.duracaoMs)]);
    }
  } finally { await rm(tmp, { recursive: true, force: true }); }
  const larg = linhas[0].map((_, i) => Math.max(...linhas.map((l) => l[i].length)));
  const fmt = (l: string[]) => l.map((c, i) => c.padEnd(larg[i])).join('  ');
  console.log(fmt(linhas[0])); console.log(larg.map((w) => '-'.repeat(w)).join('  '));
  for (const l of linhas.slice(1)) console.log(fmt(l));
  console.log(falhas === 0 ? `\nOK: ${arquivos.length}/${arquivos.length} jobs validados.` : `\nFALHA: ${falhas} job(s) reprovados.`);
  return falhas === 0 ? 0 : 1;
}
main().then((c) => process.exit(c), (e) => { console.error((e as Error).message); process.exit(1); });
