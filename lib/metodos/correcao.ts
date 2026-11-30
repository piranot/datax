/**
 * Correção monetária (método #16, Calculadora do Cidadão, BCB): a implementação mora em `lib/correcao-calculo.ts`; aqui só o ponto de entrada do catálogo.
 * Fórmula: F = Π(1 + i_t/100) sobre os meses (de, ate]; valor corrigido = V × F.
 * Premissas: nMinimo = 1 mês de taxa; mês sem taxa publicada é erro, nunca interpolado nem tratado como 0 %; taxas mensais em %; sem outliers (índices oficiais). Vedação: correção por índice de preços não é rentabilidade nem prova de perda/ganho real de um bem específico.
 * Referência: Banco Central do Brasil (2024), Calculadora do Cidadão, https://www3.bcb.gov.br/CALCIDADAO/; IBGE, Nota técnica do IPCA/INPC, https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html.
 */
export { corrigir, acumulado12, csvMemoria, METODO, METODO_URL } from '@/lib/correcao-calculo';
export type { CorrecaoEntrada, CorrecaoResultado } from '@/lib/correcao-calculo';
