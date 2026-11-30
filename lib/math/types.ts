/**
 * Contratos tipados do motor matemático (`lib/math`). Só tipos: sem lógica, sem dependências.
 * Toda função metodológica devolve `ResultadoMatematico<T>`: erro de domínio é valor (nunca exceção, nunca NaN silencioso)
 * e lacuna de dado nunca é convertida em zero.
 */

/** Citação bibliográfica verificável de um método. */
export interface CitacaoCientifica {
  autor: string;
  ano: number;
  /** Título da obra, artigo ou nota técnica. */
  obra: string;
  /** Periódico, editora ou instituição oficial (IBGE, BCB, DIEESE, IPEA, ANP, Econometrica, Biometrika...). */
  publicacao: string;
  url: string;
  doi?: string;
}

/** Premissas e vedações interpretativas que acompanham um método. */
export interface PremissasEstatistica {
  /** Tamanho mínimo de amostra aceito pelo método. */
  nMinimo: number;
  tratamentoOutliers: string;
  hipoteses: string[];
  /** Leituras proibidas (ex.: correlação ≠ causalidade; R² ≠ probabilidade ou confiança). */
  vedacoes: string[];
}

/** Ficha metodológica formal (fórmula + premissas + citações), consumível por catálogo, API e motor batch. */
export interface FichaMetodologica {
  id: string;
  nome: string;
  formula: string;
  premissas: PremissasEstatistica;
  citacoes: CitacaoCientifica[];
  versao: string;
}

export type CodigoErroMatematico = 'amostra-insuficiente' | 'entrada-invalida' | 'variancia-nula' | 'colinearidade-perfeita' | 'dominio-invalido';

/** Resultado de toda função do motor: sucesso com dados, id do método e avisos; ou falha com código estável. */
export type ResultadoMatematico<T> =
  | { ok: true; dados: T; metodoId: string; avisos: string[] }
  | { ok: false; erro: string; codigo: CodigoErroMatematico };
