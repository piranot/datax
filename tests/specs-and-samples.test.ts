import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { validarRetornoColab, type MetodoColabId, type PacoteRetornoColab, type PacoteTrabalhoColab } from '@/lib/colab';
import { sha256Canonico } from '@/lib/colab';
import { corrigir } from '@/lib/metodos/correcao';

const run = promisify(execFile);
const RAIZ = path.resolve(__dirname, '..');
const ler = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8');
const json = (rel: string) => JSON.parse(ler(rel));
const PENDENTE = '_' + 'TODO';

describe('especificações públicas', () => {
  it('server.json: schema MCP, campos obrigatórios e zero pendências', () => {
    const txt = ler('server.json'); const s = JSON.parse(txt);
    expect(txt).not.toContain(PENDENTE);
    expect(s.$schema).toBe('https://static.modelcontextprotocol.io/schemas/2025-07-09/server.schema.json');
    expect(s).toMatchObject({ name: 'io.github.piranot/datax', title: 'DATAX PIRANOT', version: '1.0.0', websiteUrl: 'https://www.piranot.com.br/datax/' });
    expect(s.remotes).toEqual([{ type: 'streamable-http', url: 'https://www.piranot.com.br/datax/mcp', headers: [{ name: 'Authorization', description: 'Bearer <DATAX_API_KEY> (or use X-Api-Key)', isRequired: true, isSecret: true }] }]);
  });

  it('mcp/tools-schema.json: 5 ferramentas com schema de entrada e exemplo', () => {
    const m = json('mcp/tools-schema.json');
    expect(m.protocolVersion).toBe('2025-06-18');
    expect(m.tools.map((t: { name: string }) => t.name)).toEqual(['catalogo', 'serie', 'consultar', 'novidades', 'verificar']);
    for (const t of m.tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.examples.length).toBeGreaterThan(0);
      expect(t.examples[0].request.params.name).toBe(t.name);
    }
    expect(m.tools.find((t: { name: string }) => t.name === 'serie').inputSchema.required).toEqual(['indicador']);
  });

  it('openapi-v1.json: 3.1.0, >= 15 paths, segurança e schemas de proveniência', () => {
    const o = json('openapi/openapi-v1.json');
    expect(o.openapi).toBe('3.1.0');
    expect(o.servers[0].url).toBe('https://www.piranot.com.br/datax/api/v1');
    const paths = Object.keys(o.paths);
    expect(paths.length).toBeGreaterThanOrEqual(15);
    for (const p of ['/catalog', '/indicadores', '/precos', '/correcao', '/loterias/{modalidade}', '/eleicoes/{uf}/{municipio}', '/financas/juros', '/financas/pix', '/imobiliario/ivgr', '/imobiliario/creci-sp', '/combustiveis', '/saude/arboviroses', '/seguranca/ssp-sp', '/seguranca/sinesp', '/ambiente/rios', '/ambiente/clima', '/agro/cepea', '/veiculos/ipva-sp', '/novidades', '/verificar', '/status.json']) expect(paths).toContain(p);
    expect(Object.keys(o.components.securitySchemes).sort()).toEqual(['ApiKeyAuth', 'BearerAuth']);
    for (const n of ['ProvenanceEnvelope', 'QualityStatus', 'ErrorResponse']) expect(o.components.schemas[n]).toBeDefined();
    // todo $ref interno aponta para algo que existe
    const refs = [...JSON.stringify(o).matchAll(/"\$ref":"#\/([^"]+)"/g)].map((m) => m[1].split('/'));
    for (const r of refs) expect(r.reduce((acc: any, k) => acc?.[k], o), r.join('/')).toBeDefined();
    // parâmetros de caminho declarados
    for (const p of paths.filter((x) => x.includes('{'))) {
      const nomes = [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      const decl = o.paths[p].get.parameters.filter((x: { in: string }) => x.in === 'path').map((x: { name: string }) => x.name);
      expect(decl).toEqual(nomes);
    }
  });
});

describe('autoridade e licença', () => {
  it('CITATION.cff e LICENSE', () => {
    const c = ler('CITATION.cff');
    expect(c).toContain('cff-version: 1.2.0');
    expect(c).toContain('title: "DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível"');
    expect(c).toContain('version: "1.0.0"');
    expect(c).toContain('date-released: "2026-11-30"');
    expect(c).toContain('url: "https://www.piranot.com.br/datax/"');
    expect(c).toContain('license: MIT');
    expect(c).toContain('PIRANOT / EJUCA');
    const l = ler('LICENSE');
    expect(l).toMatch(/^MIT License/);
    expect(l).toContain('Copyright (c) 2026 PIRANOT / EJUCA Comunicação, Marketing e Mídia Ltda.');
    expect(l).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('README bilíngue com link canônico, Mermaid e bloco de citação', () => {
    const r = ler('README.md');
    expect(r).toContain('https://www.piranot.com.br/datax/');
    expect(r).toMatch(/Escopo e manifesto de rigor/); // PT-BR
    expect(r).toMatch(/Scope and rigor manifesto/); // English
    expect(r).toContain('<a id="english"></a>');
    expect(r).toContain('flowchart LR');
    for (const k of ['Como citar o DATAX / PIRANOT', 'How to cite DATAX / PIRANOT', '@software', 'ABNT', 'APA']) expect(r).toContain(k);
    expect(r).toContain('23 métodos ativos');
    expect(r.match(/^\| `[a-z0-9-]+` \|/gm)!.length).toBeGreaterThanOrEqual(60); // 30 linhas × 2 idiomas
  });

  it('package.json público', () => {
    const p = json('package.json');
    expect(p).toMatchObject({ name: '@piranot/datax', version: '1.0.0', private: false, license: 'MIT' });
    expect(p.dependencies ?? {}).toEqual({});
    expect(Object.keys(p.devDependencies).sort()).toEqual(['@types/node', 'tsx', 'typescript', 'vitest']);
  });
});

describe('amostras', () => {
  it('séries públicas: IPCA 2024 acumula 4,83% e é usável em lib/metodos', () => {
    const s = json('datasets/samples/series-ipca-2024-ibge.json');
    expect(s.pontos).toHaveLength(12);
    const r = corrigir({ indice: 'ipca', valor: 1000, de: '2024-01', ate: '2024-12' }, s.pontos);
    expect(r.ok && r.percentual).toBeCloseTo(4.83, 2);
    const sic = json('datasets/samples/siconfi-piracicaba-dca-amostra.json');
    expect(sic.codigoIbge).toBe('3538709');
    expect(sic.linhas.length).toBeGreaterThan(5);
    const total = sic.linhas.find((l: { codConta: string }) => l.codConta === 'TotalReceitas').valorReais;
    const exceto = sic.linhas.find((l: { codConta: string }) => l.codConta === 'ReceitasExcetoIntraOrcamentarias').valorReais;
    expect(total).toBeGreaterThan(exceto);
  });

  it('preços: somente "aplicativo A/B", CEP público central e sem lacunas', () => {
    const p = json('datasets/samples/precos-cesta-anonima-piracicaba.json');
    expect(new Set(p.observacoes.map((o: { fonte: string }) => o.fonte))).toEqual(new Set(['aplicativo A', 'aplicativo B']));
    expect(new Set(p.observacoes.map((o: { cep: string }) => o.cep))).toEqual(new Set(['13400-340']));
    for (const o of p.observacoes) expect(Number.isFinite(o.precoReais) && o.precoReais > 0).toBe(true);
  });
});

describe('7 jobs de amostra no runner Python', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'datax-samples-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const jobs = readdirSync(path.join(RAIZ, 'datasets', 'samples')).filter((f) => /^0\d-.*\.job\.json$/.test(f)).sort();

  it('há exatamente 7 jobs, um por contrato', () => {
    expect(jobs).toHaveLength(7);
    expect(jobs.map((f) => json(`datasets/samples/${f}`).metodoId).sort()).toEqual(['capacidade-saude', 'cidades-similares', 'dinamismo-economico', 'inferencia-ecologica', 'ivs-idhm', 'spi-etccdi', 'x13-arima-seats']);
  });

  for (const nome of jobs) {
    it(`${nome}: sha256Entrada exato, runner conclui e todos os checks passam`, async () => {
      const job = json(`datasets/samples/${nome}`) as PacoteTrabalhoColab<MetodoColabId>;
      expect(job.protocolo).toBe('datax-colab-v1');
      expect(job.sha256Entrada).toBe(sha256Canonico(job.entrada));
      await run('python3', [path.join(RAIZ, 'colab', 'datax_colab_runner.py'), '--in', path.join(RAIZ, 'datasets', 'samples', nome), '--out', tmp], { cwd: RAIZ });
      const ret = JSON.parse(readFileSync(path.join(tmp, `${job.jobId}.result.json`), 'utf8')) as PacoteRetornoColab<MetodoColabId>;
      expect(ret.statusExecucao, JSON.stringify(ret.erroRemoto)).toBe('concluido');
      const checks = validarRetornoColab(job, ret as never);
      expect(checks.filter((c) => !c.ok)).toEqual([]);
      expect(checks.length).toBeGreaterThan(0);
    }, 60_000);
  }

  it('SPI de amostra preserva lacunas como null (nunca zero)', async () => {
    const job = json('datasets/samples/04-spi-etccdi.job.json') as PacoteTrabalhoColab<'spi-etccdi'>;
    expect(job.entrada.chuvaMensalMm.filter((m) => m.mm === null).length).toBeGreaterThanOrEqual(1);
    const ret = JSON.parse(readFileSync(path.join(tmp, `${job.jobId}.result.json`), 'utf8')) as PacoteRetornoColab<'spi-etccdi'>;
    job.entrada.chuvaMensalMm.forEach((m, i) => { if (m.mm === null) expect(ret.saida!.spi[i].valor).toBeNull(); });
  }, 60_000);
});

describe('auditoria de sanitização', () => {
  it('scanner anti-vazamento: exit code 0 e 0 achados', async () => {
    const { stdout } = await run('node', [path.join(RAIZ, 'scripts', 'audit-sanitization.mjs')], { cwd: RAIZ });
    const resumo = JSON.parse(stdout.split('\n').find((l) => l.startsWith('{'))!);
    expect(resumo).toMatchObject({ achados: 0, ok: true });
  }, 60_000);

  it('scanner detecta vazamentos de verdade (raiz temporária com iscas)', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'datax-audit-'));
    try {
      const { writeFileSync, mkdirSync } = await import('node:fs');
      mkdirSync(path.join(dir, 'datasets', 'samples'), { recursive: true });
      writeFileSync(path.join(dir, 'a.txt'), ['/' + 'srv/x', 'http://127.0.0.1:' + '3000', '192.168' + '.0.10', 'gh' + 'p_' + 'a'.repeat(30), 'x' + PENDENTE].join('\n'));
      writeFileSync(path.join(dir, 'datasets', 'samples', 'precos-x.json'), '{"loja":"Carre' + 'four"}');
      writeFileSync(path.join(dir, '.env'), 'X=1');
      const r = await run('node', [path.join(RAIZ, 'scripts', 'audit-sanitization.mjs'), dir]).then(() => ({ code: 0, err: '' }), (e) => ({ code: e.code as number, err: String(e.stderr) }));
      expect(r.code).toBe(1);
      for (const cat of ['caminho-de-servidor', 'ip-ou-porta-privada', 'segredo', 'placeholder-pendente', 'varejista-em-preco', 'arquivo-proibido']) expect(r.err, cat).toContain(`[${cat}]`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
