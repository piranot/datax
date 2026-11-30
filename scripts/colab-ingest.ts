import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { confinarCaminho, ingerirRetornoColab, reconciliarTimeoutsColab } from '@/lib/colab';
import { getDataDir } from '@/lib/data/env';

// Uso: npm run colab:ingest -- [--arquivo <result.json> | --dir <pasta_inbox>] [--reconciliar-timeouts] [--data-dir <dir>]
// Retorno inválido vai para quarentena/colab-batches/ (0 retentativas); o último latest.json bom fica intacto.
const args = process.argv.slice(2);
const val = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const arquivo = val('--arquivo'), dir = val('--dir'), reconciliar = args.includes('--reconciliar-timeouts');
const dataDir = val('--data-dir') ? path.resolve(val('--data-dir')!) : getDataDir();
if ((arquivo && dir) || (!arquivo && !dir && !reconciliar)) {
  console.error('Uso: [--arquivo <result.json> | --dir <pasta>] [--reconciliar-timeouts] [--data-dir <dir>]');
  process.exit(2);
}
async function main(): Promise<number> {
  let problemas = 0;
  const alvos: string[] = [];
  if (arquivo) { const abs = path.resolve(arquivo); alvos.push(confinarCaminho(path.dirname(abs), path.basename(abs))); }
  if (dir) {
    const raiz = path.resolve(dir);
    for (const n of (await readdir(raiz)).filter((x) => x.endsWith('.json')).sort()) alvos.push(confinarCaminho(raiz, n));
  }
  for (const f of alvos) {
    try {
      const r = await ingerirRetornoColab(JSON.parse(await readFile(f, 'utf8')), { dataDir });
      if (r.acao === 'quarentena' || r.acao === 'esgotado') problemas++;
      console.log(JSON.stringify({ arquivo: path.basename(f), acao: r.acao, promovido: r.promovido, jobId: r.jobId, proximaTentativaEm: r.proximaTentativaEm, falhas: r.checks.filter((c) => !c.ok) }));
    } catch (e) { problemas++; console.error(`${path.basename(f)}: ${(e as Error).message}`); }
  }
  if (reconciliar) console.log(JSON.stringify({ timeouts: await reconciliarTimeoutsColab({ dataDir }) }));
  return problemas ? 1 : 0;
}
main().then((c) => process.exit(c), (e) => { console.error((e as Error).message); process.exit(1); });
