#!/usr/bin/env node
// Scanner anti-vazamento do repositório público DATAX.
// Uso: node scripts/audit-sanitization.mjs [raiz]   → exit 0 (limpo) ou 1 (achados). Sem dependências.
// Os padrões são montados por concatenação para que este arquivo não contenha, ele mesmo, nenhum literal proibido.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const IGNORAR_DIRS = new Set(['node_modules', '.git', '.datax-state', '__pycache__']);
const MAX_BYTES = 8 * 1024 * 1024;
const S = '/'; // separador usado para montar os padrões de caminho

const PADROES = [
  { categoria: 'caminho-de-servidor', re: new RegExp(`(?<![\\w.:-])${S}(?:srv|opt)${S}`, 'g') },
  { categoria: 'caminho-de-servidor', re: new RegExp(`(?<![\\w.:-])${S}home${S}[A-Za-z_][\\w.-]*`, 'g') },
  { categoria: 'caminho-de-servidor', re: new RegExp(`(?<![\\w.:-])${S}(?:root|var${S}www|Users)${S}[\\w.-]+`, 'g') },
  { categoria: 'ip-ou-porta-privada', re: /\b127\.0\.0\.1:\d+/g },
  { categoria: 'ip-ou-porta-privada', re: /\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/g },
  { categoria: 'ip-ou-porta-privada', re: /\b192\.168\.\d{1,3}\.\d{1,3}\b/g },
  { categoria: 'ip-ou-porta-privada', re: /(?<![\w.])10\.\d{1,3}\.\d{1,3}\.\d{1,3}(?![\w.])/g },
  { categoria: 'ip-ou-porta-privada', re: new RegExp('workers' + '\\.dev', 'gi') },
  { categoria: 'segredo', re: new RegExp('(?<![\\w-])gh[po]' + '_[A-Za-z0-9]{20,}', 'g') },
  { categoria: 'segredo', re: new RegExp('github' + '_pat_[A-Za-z0-9_]{20,}', 'g') },
  { categoria: 'segredo', re: new RegExp('(?<![A-Za-z0-9_-])s' + 'k-[A-Za-z0-9_-]{20,}', 'g') },
  { categoria: 'segredo', re: new RegExp('AI' + 'za[0-9A-Za-z_-]{30,}', 'g') },
  { categoria: 'segredo', re: new RegExp('BEGIN [A-Z ]*PRIV' + 'ATE KEY', 'g') },
  { categoria: 'segredo', re: new RegExp('SMTP' + '_PASSWORD', 'gi') },
  { categoria: 'segredo', re: new RegExp('pay' + 'pal.{0,40}sec' + 'ret', 'gi') },
  { categoria: 'placeholder-pendente', re: new RegExp('_' + 'TODO', 'g') },
];
// Varejistas só importam nas amostras de preços.
const VAREJISTAS = ['carre' + 'four', 'pão de açúcar', 'pao de acucar', 'atacad' + 'ão', 'assa' + 'í', 'walm' + 'art', 'bomp' + 'reço', 'savegn' + 'ago', 'ifo' + 'od', 'rap' + 'pi', 'mercado ' + 'livre', 'ama' + 'zon', 'maga' + 'lu', 'nag' + 'umo', 'hir' + 'ota', 'zaf' + 'fari', 'anger' + 'oni', 'bre' + 'tas', 'st marc' + 'he', 'sam\'s ' + 'club', 'sond' + 'a supermercados', 'shop' + 'per'];
const RE_VAREJISTA = new RegExp(`(?<![\\p{L}\\d])(?:${VAREJISTAS.join('|')})(?![\\p{L}\\d])`, 'giu');
const PROIBIDOS = [/^\.env(\..*)?$/i, /\.db$/i, /\.sqlite\d*$/i, /\.sqlite\d*-(wal|shm|journal)$/i, /\.pem$/i, /\.key$/i];

const achados = [];
const add = (arquivo, categoria, detalhe, linha) => achados.push({ arquivo, categoria, detalhe, ...(linha ? { linha } : {}) });
let arquivosVarridos = 0;

function* percorrer(dir) {
  for (const nome of readdirSync(dir, { withFileTypes: true })) {
    if (nome.isDirectory()) { if (!IGNORAR_DIRS.has(nome.name)) yield* percorrer(path.join(dir, nome.name)); }
    else if (nome.isFile()) yield path.join(dir, nome.name);
  }
}

for (const abs of percorrer(RAIZ)) {
  const rel = path.relative(RAIZ, abs).split(path.sep).join('/');
  arquivosVarridos++;
  if (PROIBIDOS.some((re) => re.test(path.basename(abs)))) add(rel, 'arquivo-proibido', 'tipo de arquivo não permitido no repositório público');
  if (statSync(abs).size > MAX_BYTES) continue;
  const buf = readFileSync(abs);
  if (buf.includes(0)) continue; // binário
  const linhas = buf.toString('utf8').split('\n');
  const ehPreco = /^datasets\/samples\/precos-.*\.json$/.test(rel);
  linhas.forEach((texto, i) => {
    for (const { categoria, re } of PADROES) {
      re.lastIndex = 0;
      const m = re.exec(texto);
      if (m) add(rel, categoria, m[0].slice(0, 60), i + 1);
    }
    if (ehPreco) { RE_VAREJISTA.lastIndex = 0; const m = RE_VAREJISTA.exec(texto); if (m) add(rel, 'varejista-em-preco', m[0], i + 1); }
  });
}

if (existsSync(path.join(RAIZ, '.git'))) {
  try {
    const n = Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim());
    if (n !== 1) add('.git', 'historico-git', `esperado exatamente 1 commit, encontrado ${n}`);
  } catch (e) { add('.git', 'historico-git', `não foi possível contar commits: ${String(e.message).split('\n')[0]}`); }
}

const resumo = { achados: achados.length, arquivosVarridos, ok: achados.length === 0 };
if (achados.length === 0) {
  console.log(JSON.stringify(resumo));
  console.log(`Auditoria limpa: ${arquivosVarridos} arquivos, 0 vazamentos.`);
  process.exit(0);
}
for (const a of achados) console.error(`[${a.categoria}] ${a.arquivo}${a.linha ? `:${a.linha}` : ''} — ${a.detalhe}`);
console.error(JSON.stringify(resumo));
process.exit(1);
