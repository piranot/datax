/** Ponto de entrada único do motor matemático: `lib/math/*` mais os métodos de `lib/metodos/*` (cada função traz Fórmula, Premissas e Referência no JSDoc). */
export * from '@/lib/math/types';
export * from '@/lib/math/distributions';
export * from '@/lib/math/stratified-quantiles';
export * from '@/lib/math/dispersion';
export * from '@/lib/math/correlation';
export * from '@/lib/math/regression';
export * from '@/lib/math/timeseries';
export * from '@/lib/math/applied-catalog';
export * from '@/lib/math/catalog-contracts';
export { corrigir } from '@/lib/metodos/correcao';
export { deflacionar, fatorDeflator } from '@/lib/metodos/deflacao';
export { juroReal } from '@/lib/metodos/juro-real';
export { proporcaoWilson } from '@/lib/metodos/proporcao-wilson';
export { taxaPor100mil } from '@/lib/metodos/taxa-por-100mil';
