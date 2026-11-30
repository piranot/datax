/**
 * Protocolo servidor ↔ Google Colab (Fase 3). O servidor exporta jobs JSON; o Colab calcula os 7 contratos
 * formais de `lib/math/catalog-contracts.ts` e devolve resultados com hash (e HMAC opcional); nada é promovido sem checks.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type {
  EntradaCapacidadeSaude, EntradaCidadesSimilares, EntradaDinamismoEconomico, EntradaInferenciaEcologica, EntradaIvsIdhm, EntradaSpiEtccdi, EntradaX13,
  SaidaCapacidadeSaude, SaidaCidadesSimilares, SaidaDinamismoEconomico, SaidaInferenciaEcologica, SaidaIvsIdhm, SaidaSpiEtccdi, SaidaX13,
} from '@/lib/math/catalog-contracts';

export const PROTOCOLO_COLAB = 'datax-colab-v1' as const;

export type MetodoColabId = 'inferencia-ecologica' | 'ivs-idhm' | 'x13-arima-seats' | 'spi-etccdi' | 'dinamismo-economico' | 'cidades-similares' | 'capacidade-saude';

export const METODOS_COLAB_IDS: readonly MetodoColabId[] = ['inferencia-ecologica', 'ivs-idhm', 'x13-arima-seats', 'spi-etccdi', 'dinamismo-economico', 'cidades-similares', 'capacidade-saude'] as const;

export interface MapaContratosColab {
  'inferencia-ecologica': { entrada: EntradaInferenciaEcologica; saida: SaidaInferenciaEcologica };
  'ivs-idhm': { entrada: EntradaIvsIdhm; saida: SaidaIvsIdhm };
  'x13-arima-seats': { entrada: EntradaX13; saida: SaidaX13 };
  'spi-etccdi': { entrada: EntradaSpiEtccdi; saida: SaidaSpiEtccdi };
  'dinamismo-economico': { entrada: EntradaDinamismoEconomico; saida: SaidaDinamismoEconomico };
  'cidades-similares': { entrada: EntradaCidadesSimilares; saida: SaidaCidadesSimilares };
  'capacidade-saude': { entrada: EntradaCapacidadeSaude; saida: SaidaCapacidadeSaude };
}

/** `tentativa` = retentativas já agendadas (0 no export). Política: 15 min → 60 min → 240 min → esgotado. */
export interface PacoteTrabalhoColab<M extends MetodoColabId> {
  protocolo: typeof PROTOCOLO_COLAB;
  jobId: string;
  metodoId: M;
  versaoContrato: string;
  competencia: string;
  criadoEm: string;
  expiraEm: string;
  tentativa: number;
  maxTentativas: number;
  sha256Entrada: string;
  entrada: MapaContratosColab[M]['entrada'];
}

export interface TelemetriaColab { inicioEm: string; fimEm: string; duracaoMs: number; ambiente: 'google-colab' | 'local-batch'; pythonVersao: string; acelerador: string }
export interface ErroRemotoColab { codigo: string; mensagem: string; transiente: boolean }

export interface PacoteRetornoColab<M extends MetodoColabId> {
  protocolo: typeof PROTOCOLO_COLAB;
  jobId: string;
  metodoId: M;
  versaoContrato: string;
  sha256Entrada: string;
  sha256Saida: string | null;
  hmacAssinatura?: string;
  statusExecucao: 'concluido' | 'erro';
  erroRemoto?: ErroRemotoColab;
  telemetria: TelemetriaColab;
  saida: MapaContratosColab[M]['saida'] | null;
}

/** Ordem por ponto de código Unicode: idêntica à de `sort_keys=True` do Python (a ordem padrão do JS usa unidades UTF-16). */
function cmpPontoDeCodigo(a: string, b: string): number {
  const ia = a[Symbol.iterator](), ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next(), y = ib.next();
    if (x.done || y.done) return x.done === y.done ? 0 : x.done ? -1 : 1;
    const d = x.value.codePointAt(0)! - y.value.codePointAt(0)!;
    if (d !== 0) return d;
  }
}

/**
 * JSON determinístico: chaves ordenadas recursivamente, sem espaços. Equivale a
 * `json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False)` do Python (números formatados como no JS;
 * o runner Python reproduz essa formatação). `undefined` em objeto é omitido; NaN/Infinity viram `null` (como `JSON.stringify`).
 */
export function serializarCanonico(valor: unknown): string {
  if (valor === null || valor === undefined) return 'null';
  if (Array.isArray(valor)) return `[${valor.map((v) => (v === undefined || typeof v === 'function' ? 'null' : serializarCanonico(v))).join(',')}]`;
  if (typeof valor === 'object') {
    const o = valor as Record<string, unknown>;
    const partes = Object.keys(o).filter((k) => o[k] !== undefined && typeof o[k] !== 'function').sort(cmpPontoDeCodigo)
      .map((k) => `${JSON.stringify(k)}:${serializarCanonico(o[k])}`);
    return `{${partes.join(',')}}`;
  }
  return JSON.stringify(valor) ?? 'null';
}

export const sha256Canonico = (valor: unknown): string => createHash('sha256').update(serializarCanonico(valor), 'utf8').digest('hex');

type BaseAssinatura = Pick<PacoteRetornoColab<MetodoColabId>, 'jobId' | 'metodoId' | 'sha256Entrada' | 'sha256Saida'>;

export function assinarRetornoColab(retorno: BaseAssinatura, segredo: string): string {
  return createHmac('sha256', segredo).update(`${retorno.jobId}:${retorno.metodoId}:${retorno.sha256Entrada}:${retorno.sha256Saida ?? ''}`, 'utf8').digest('hex');
}

/** Comparação em tempo constante. Sem assinatura, assinatura malformada ou de outro tamanho: falso. */
export function verificarAssinaturaColab(retorno: BaseAssinatura & { hmacAssinatura?: string }, segredo: string): boolean {
  const recebida = retorno.hmacAssinatura;
  if (typeof recebida !== 'string' || !/^[0-9a-f]{64}$/i.test(recebida)) return false;
  const esperada = Buffer.from(assinarRetornoColab(retorno, segredo), 'hex');
  const lida = Buffer.from(recebida, 'hex');
  return esperada.length === lida.length && timingSafeEqual(esperada, lida);
}

/** Resolve `alvo` dentro de `raiz` (path.resolve + path.relative); lança se escapar (`..`, caminho absoluto externo, byte nulo). */
export function confinarCaminho(raiz: string, alvo: string): string {
  if (alvo.includes('\0') || raiz.includes('\0')) throw new Error('caminho inválido (byte nulo)');
  const base = path.resolve(raiz);
  const abs = path.resolve(base, alvo);
  const rel = path.relative(base, abs);
  if (path.isAbsolute(rel) || rel.split(path.sep)[0] === '..') throw new Error(`caminho fora do diretório permitido: ${alvo}`);
  return abs;
}
