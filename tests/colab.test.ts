import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_TENTATIVAS_COLAB, METODOS_COLAB_IDS, POLITICA_RETRY_MINUTOS, assinarRetornoColab, confinarCaminho, exportarJobColab, ingerirRetornoColab,
  lerResultadoPromovidoColab, reconciliarTimeoutsColab, serializarCanonico, sha256Canonico, validarRetornoColab, verificarAssinaturaColab,
  type MapaContratosColab, type MetodoColabId, type PacoteRetornoColab,
} from '@/lib/colab';

const run = promisify(execFile);
const RAIZ = path.resolve(__dirname, '..');
const RUNNER = path.join(RAIZ, 'colab', 'datax_colab_runner.py');
const T0 = new Date('2026-11-30T12:00:00.000Z');
const mais = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'datax-colab-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** PRNG determinístico (LCG) para dados sintéticos. */
function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

function entradas(): { [M in MetodoColabId]: MapaContratosColab[M]['entrada'] } {
  const r = lcg(7);
  const secoes = Array.from({ length: 40 }, (_, i) => {
    const x = 0.1 + 0.8 * r(); const validos = 200 + Math.floor(r() * 300);
    const v = 0.6 * x + 0.25 * (1 - x) + (r() - 0.5) * 0.04;
    return { id: `s${i}`, votosCandidato: Math.round(v * validos), votosValidos: validos, perfilEntorno: { jovens: x, demais: 1 - x } };
  });
  const serie = Array.from({ length: 48 }, (_, t) => ({ data: `${2022 + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`, valor: 100 * (1 + 0.004 * t) * (1 + 0.15 * Math.sin((2 * Math.PI * (t % 12)) / 12)) * (1 + (r() - 0.5) * 0.01) }));
  const chuva = Array.from({ length: 480 }, (_, t) => {
    const mes = `${1986 + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
    const sazonal = 1 + Math.cos((2 * Math.PI * (t % 12)) / 12);
    const u = r(); const mm = t % 12 === 7 && u < 0.2 ? 0 : Math.round(sazonal * 80 * (0.2 + -Math.log(1 - r() * 0.999)) * 10) / 10;
    return { mes, mm: t === 100 || t === 470 ? null : mm };
  });
  const municipios = Array.from({ length: 15 }, (_, i) => { const c = i % 3; return { codigo: String(3500000 + i), variaveis: { renda: c * 10 + r(), escolaridade: c * 5 + r() * 2, densidade: (2 - c) * 100 + r() * 10 } }; });
  return {
    'inferencia-ecologica': { secoes },
    'ivs-idhm': { municipio: '3538709', ano: 2022, indicadores: { ivsInfraestruturaUrbana: 0.2, ivsCapitalHumano: 0.3, ivsRendaTrabalho: 0.25, idhmLongevidade: 0.85, idhmEducacao: 0.72, idhmRenda: 0.78 } },
    'x13-arima-seats': { serie, periodo: 12, transformacao: 'auto' },
    'spi-etccdi': { chuvaMensalMm: chuva, escalaMeses: 3, periodoReferencia: { inicio: '1986-01', fim: '2025-12' } },
    'dinamismo-economico': { municipio: '3538709', ano: 2025, empresasAtivas: 20000, empresasAbertas: 1800, empresasFechadas: 1200 },
    'cidades-similares': { municipios, k: 3 },
    'capacidade-saude': { municipio: '3538709', competencia: '2026-09', leitosSus: 950, medicos: 2100, populacao: 430000 },
  };
}

async function rodarRunner(jobFile: string, env: Record<string, string> = {}): Promise<{ resultado: PacoteRetornoColab<MetodoColabId>; arquivo: string }> {
  const outDir = path.join(dir, 'inbox');
  await run('python3', [RUNNER, '--in', jobFile, '--out', outDir], { cwd: RAIZ, env: { ...process.env, ...env } });
  const arquivo = path.join(outDir, `${path.basename(jobFile).replace(/\.job\.json$/, '')}.result.json`);
  return { resultado: JSON.parse(readFileSync(arquivo, 'utf8')), arquivo };
}
const refazer = (r: PacoteRetornoColab<MetodoColabId>, mut: (s: any) => void): PacoteRetornoColab<MetodoColabId> => {
  const c = structuredClone(r); mut(c.saida); c.sha256Saida = sha256Canonico(c.saida); return c;
};

describe('serialização canônica e confinamento', () => {
  it('ordena chaves recursivamente, sem espaços', () => {
    expect(serializarCanonico({ b: [1, { z: 1, a: 2 }], a: 'é', c: null, u: undefined })).toBe('{"a":"é","b":[1,{"a":2,"z":1}],"c":null}');
  });
  it('é idêntica ao runner Python (inclusive formatação numérica)', async () => {
    const v = { b: [1, 1e-7, 1e21, 123456789012345680000, 0.000001, 1.5e-7, 100.5, 0.1 + 0.2], a: 'é\n"x"', d: true, e: { y: null, x: 5 } };
    const code = `import sys,json;sys.path.insert(0,'colab');import datax_colab_runner as r;print(r.serializar_canonico(json.loads(sys.argv[1])),end='')`;
    const { stdout } = await run('python3', ['-c', code, JSON.stringify(v)], { cwd: RAIZ });
    expect(stdout).toBe(serializarCanonico(v));
  });
  it('confinarCaminho rejeita escapes', () => {
    expect(confinarCaminho(dir, 'a/b.json')).toBe(path.join(dir, 'a', 'b.json'));
    expect(() => confinarCaminho(dir, '../fora.json')).toThrow();
    expect(() => confinarCaminho(dir, 'a/../../fora')).toThrow();
    expect(() => confinarCaminho(dir, '/etc/passwd')).toThrow();
    expect(() => confinarCaminho(dir, `${dir}-irmao/x`)).toThrow();
  });
  it('HMAC válido/inválido', () => {
    const base = { jobId: 'j1', metodoId: 'ivs-idhm' as const, sha256Entrada: 'a'.repeat(64), sha256Saida: 'b'.repeat(64) };
    const sig = assinarRetornoColab(base, 'segredo');
    expect(verificarAssinaturaColab({ ...base, hmacAssinatura: sig }, 'segredo')).toBe(true);
    expect(verificarAssinaturaColab({ ...base, hmacAssinatura: sig }, 'outro')).toBe(false);
    expect(verificarAssinaturaColab({ ...base, hmacAssinatura: 'zz' }, 'segredo')).toBe(false);
    expect(verificarAssinaturaColab(base, 'segredo')).toBe(false);
  });
});

describe('fim a fim: export → runner Python → ingestão', () => {
  for (const metodo of METODOS_COLAB_IDS) {
    it(`${metodo}: promovido e latest.json gravado`, async () => {
      const { job, arquivoJob } = await exportarJobColab({ metodoId: metodo, competencia: '2026-10', entrada: entradas()[metodo] as never, dataDir: dir, now: T0 });
      expect(existsSync(arquivoJob)).toBe(true);
      const { resultado } = await rodarRunner(arquivoJob);
      expect(resultado.statusExecucao, JSON.stringify(resultado.erroRemoto)).toBe('concluido');
      expect(resultado.sha256Entrada).toBe(job.sha256Entrada);
      const out = await ingerirRetornoColab(resultado, { dataDir: dir, now: T0 });
      expect(out.checks.filter((c) => !c.ok)).toEqual([]);
      expect(out.promovido).toBe(true);
      expect(out.acao).toBe('promovido');
      expect(existsSync(path.join(dir, 'colab-batches', metodo, 'latest.json'))).toBe(true);
      expect(existsSync(arquivoJob)).toBe(false);
      expect((await lerResultadoPromovidoColab(metodo, dir))?.jobId).toBe(job.jobId);
    }, 60_000);
  }

  it('SPI preserva null e Ward/ X13 respeitam o contrato', async () => {
    const e = entradas();
    const spi = await exportarJobColab({ metodoId: 'spi-etccdi', competencia: 'c', entrada: e['spi-etccdi'], dataDir: dir, now: T0 });
    const { resultado } = await rodarRunner(spi.arquivoJob);
    const s = resultado.saida as MapaContratosColab['spi-etccdi']['saida'];
    expect(s.spi[100].valor).toBeNull();
    expect(s.spi[470].valor).toBeNull();
    expect(s.spi.filter((x) => x.valor !== null).length).toBeGreaterThan(400);
    expect(s.rx1dayMm).toBeNull();
  }, 60_000);
});

describe('segurança e falhas', () => {
  const preparar = async (metodo: MetodoColabId = 'dinamismo-economico', env: Record<string, string> = {}) => {
    const { job, arquivoJob } = await exportarJobColab({ metodoId: metodo, competencia: 'c', entrada: entradas()[metodo] as never, dataDir: dir, now: T0 });
    const { resultado } = await rodarRunner(arquivoJob, env);
    return { job, arquivoJob, resultado };
  };
  const latest = (m: MetodoColabId) => path.join(dir, 'colab-batches', m, 'latest.json');
  const quarentenas = () => { const d = path.join(dir, 'quarentena', 'colab-batches'); return existsSync(d) ? readdirSync(d) : []; };

  it('HMAC válido é promovido; HMAC inválido vai para quarentena', async () => {
    const ok = await preparar('capacidade-saude', { DATAX_COLAB_HMAC_SECRET: 'segredo-teste' });
    expect(ok.resultado.hmacAssinatura).toMatch(/^[0-9a-f]{64}$/);
    expect((await ingerirRetornoColab(ok.resultado, { dataDir: dir, segredoHmac: 'segredo-teste', now: T0 })).acao).toBe('promovido');

    const ruim = await preparar('dinamismo-economico', { DATAX_COLAB_HMAC_SECRET: 'segredo-teste' });
    const r = await ingerirRetornoColab(ruim.resultado, { dataDir: dir, segredoHmac: 'outro-segredo', now: T0 });
    expect(r.acao).toBe('quarentena');
    expect(r.checks.find((c) => c.check === 'assinatura-hmac')?.ok).toBe(false);
    expect(existsSync(latest('dinamismo-economico'))).toBe(false);
    const semAssinatura = await preparar('ivs-idhm');
    expect((await ingerirRetornoColab(semAssinatura.resultado, { dataDir: dir, segredoHmac: 'x', now: T0 })).acao).toBe('quarentena');
  }, 60_000);

  it('hash adulterado → quarentena e latest.json bom intacto', async () => {
    const bom = await preparar();
    await ingerirRetornoColab(bom.resultado, { dataDir: dir, now: T0 });
    const antes = readFileSync(latest('dinamismo-economico'), 'utf8');
    const outro = await preparar();
    const resultado = outro.resultado;
    const adulterado = structuredClone(resultado) as PacoteRetornoColab<'dinamismo-economico'>;
    adulterado.saida!.natalidadePct = 50; // sem recalcular sha256Saida
    const r = await ingerirRetornoColab(adulterado, { dataDir: dir, now: T0 });
    expect(r.acao).toBe('quarentena');
    expect(r.checks.find((c) => c.check === 'hash-saida')?.ok).toBe(false);
    expect(readFileSync(latest('dinamismo-economico'), 'utf8')).toBe(antes);
    expect(quarentenas().length).toBe(1);
  }, 60_000);

  it('violação matemática (proporção > 1; null virando 0 no SPI) → quarentena sem tocar no latest', async () => {
    const e = await preparar('inferencia-ecologica');
    expect((await ingerirRetornoColab(e.resultado, { dataDir: dir, now: T0 })).promovido).toBe(true);
    const antesE = readFileSync(latest('inferencia-ecologica'), 'utf8');
    const e2 = await exportarJobColab({ metodoId: 'inferencia-ecologica', competencia: 'x', entrada: entradas()['inferencia-ecologica'], dataDir: dir, now: T0 });
    const ruim = refazer({ ...e.resultado, jobId: e2.job.jobId, sha256Entrada: e2.job.sha256Entrada }, (s) => { s.estimativas[0].proporcao = 1.2; s.estimativas[0].superior = 1.3; });
    const r = await ingerirRetornoColab(ruim, { dataDir: dir, now: T0 });
    expect(r.acao).toBe('quarentena');
    expect(r.checks.find((c) => c.check === 'faixa-0-1')?.ok).toBe(false);
    expect(readFileSync(latest('inferencia-ecologica'), 'utf8')).toBe(antesE);

    const s = await preparar('spi-etccdi');
    expect((await ingerirRetornoColab(s.resultado, { dataDir: dir, now: T0 })).promovido).toBe(true);
    const antesS = readFileSync(latest('spi-etccdi'), 'utf8');
    const s2 = await exportarJobColab({ metodoId: 'spi-etccdi', competencia: 'y', entrada: entradas()['spi-etccdi'], dataDir: dir, now: T0 });
    const zero = refazer({ ...s.resultado, jobId: s2.job.jobId, sha256Entrada: s2.job.sha256Entrada }, (x) => { x.spi[100].valor = 0; });
    const rz = await ingerirRetornoColab(zero, { dataDir: dir, now: T0 });
    expect(rz.acao).toBe('quarentena');
    expect(rz.checks.find((c) => c.check === 'lacuna-nunca-zero')?.ok).toBe(false);
    expect(readFileSync(latest('spi-etccdi'), 'utf8')).toBe(antesS);
    expect(quarentenas().length).toBe(2);
    const led = JSON.parse(readFileSync(path.join(dir, 'colab-jobs', 'ledger', `${s2.job.jobId}.meta.json`), 'utf8'));
    expect(led.status).toBe('quarentena');
    expect(led.tentativa).toBe(0); // 0 retentativas
  }, 90_000);

  it('NaN na saída é detectado', async () => {
    const { job, resultado } = await preparar();
    const ruim = structuredClone(resultado) as PacoteRetornoColab<'dinamismo-economico'>;
    ruim.saida!.natalidadePct = NaN;
    expect(validarRetornoColab(job, ruim as never).find((c) => c.check === 'sem-nan')?.ok).toBe(false);
  }, 30_000);

  it('idempotência: segundo envio → ja-promovido', async () => {
    const { resultado } = await preparar();
    expect((await ingerirRetornoColab(resultado, { dataDir: dir, now: T0 })).acao).toBe('promovido');
    const r2 = await ingerirRetornoColab(resultado, { dataDir: dir, now: T0 });
    expect(r2).toMatchObject({ acao: 'ja-promovido', promovido: true });
    expect(quarentenas()).toEqual([]);
  }, 30_000);

  it('job inexistente ou jobId com path traversal → quarentena, nada gravado fora do estado', async () => {
    const { resultado } = await preparar();
    const r = await ingerirRetornoColab({ ...resultado, jobId: '../../fora' }, { dataDir: dir, now: T0 });
    expect(r.acao).toBe('quarentena');
    expect(existsSync(path.join(dir, '..', 'fora.json'))).toBe(false);
    expect((await ingerirRetornoColab({ ...resultado, jobId: 'inexistente-1' }, { dataDir: dir, now: T0 })).acao).toBe('quarentena');
  }, 30_000);

  const erroTransiente = (r: PacoteRetornoColab<MetodoColabId>): PacoteRetornoColab<MetodoColabId> => ({ ...r, statusExecucao: 'erro', saida: null, sha256Saida: null, hmacAssinatura: undefined, erroRemoto: { codigo: 'sessao-colab-encerrada', mensagem: 'runtime desconectado', transiente: true } });

  it('erro transiente: retentativa 15m → 60m → 240m → esgotado (quarentena definitiva)', async () => {
    const { job, resultado } = await preparar('capacidade-saude');
    const falho = erroTransiente(resultado);
    let agora = T0;
    for (const min of POLITICA_RETRY_MINUTOS) {
      const r = await ingerirRetornoColab(falho, { dataDir: dir, now: agora });
      expect(r.acao).toBe('retentativa-agendada');
      expect(r.proximaTentativaEm).toBe(mais(agora, min).toISOString());
      agora = mais(agora, min);
    }
    const ledger = () => JSON.parse(readFileSync(path.join(dir, 'colab-jobs', 'ledger', `${job.jobId}.meta.json`), 'utf8'));
    expect(ledger()).toMatchObject({ status: 'retentativa_agendada', tentativa: MAX_TENTATIVAS_COLAB });
    const fim = await ingerirRetornoColab(falho, { dataDir: dir, now: agora });
    expect(fim.acao).toBe('esgotado');
    expect(ledger().status).toBe('esgotado');
    expect(quarentenas().length).toBe(1);
    expect(existsSync(latest('capacidade-saude'))).toBe(false);
  }, 30_000);

  it('erro não transiente → quarentena direta (0 retentativas)', async () => {
    const { job, resultado } = await preparar('ivs-idhm');
    const r = await ingerirRetornoColab({ ...erroTransiente(resultado), erroRemoto: { codigo: 'entrada-invalida', mensagem: 'x', transiente: false } }, { dataDir: dir, now: T0 });
    expect(r.acao).toBe('quarentena');
    expect(JSON.parse(readFileSync(path.join(dir, 'colab-jobs', 'ledger', `${job.jobId}.meta.json`), 'utf8')).tentativa).toBe(0);
  }, 30_000);

  it('timeouts: 15m → 60m → 240m → esgotado; antes do prazo nada muda', async () => {
    const { job } = await exportarJobColab({ metodoId: 'dinamismo-economico', competencia: 'c', entrada: entradas()['dinamismo-economico'], dataDir: dir, now: T0, ttlHoras: 1 });
    expect(await reconciliarTimeoutsColab({ dataDir: dir, now: mais(T0, 30) })).toEqual({ reagendados: [], esgotados: [] });
    let agora = mais(T0, 61);
    const lerLedger = () => JSON.parse(readFileSync(path.join(dir, 'colab-jobs', 'ledger', `${job.jobId}.meta.json`), 'utf8'));
    for (const min of POLITICA_RETRY_MINUTOS) {
      expect(await reconciliarTimeoutsColab({ dataDir: dir, now: agora })).toEqual({ reagendados: [job.jobId], esgotados: [] });
      expect(lerLedger().proximaTentativaEm).toBe(mais(agora, min).toISOString());
      agora = new Date(Date.parse(lerLedger().expiraEm) + 1000);
    }
    expect(await reconciliarTimeoutsColab({ dataDir: dir, now: agora })).toEqual({ reagendados: [], esgotados: [job.jobId] });
    expect(lerLedger().status).toBe('esgotado');
    expect(quarentenas().length).toBe(1);
    expect(existsSync(path.join(dir, 'colab-jobs', 'outbox', `${job.jobId}.job.json`))).toBe(false);
  });
});
