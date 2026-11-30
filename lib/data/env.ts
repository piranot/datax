import path from 'node:path';

/** Diretório de estado (staging, quarentena, lotes promovidos). Padrão: `.datax-state` na pasta de trabalho. */
export function getDataDir(): string {
  return process.env.DATAX_DATA_DIR || path.resolve(process.cwd(), '.datax-state');
}
