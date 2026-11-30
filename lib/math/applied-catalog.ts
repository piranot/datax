/** Métodos puros do catálogo (#5, #6, #11, #15, #18, #20) como funções aplicadas sobre dados já coletados. Nunca chamam fonte externa. */
import type { ResultadoMatematico } from '@/lib/math/types';
import { quiQuadradoPValorSuperior } from '@/lib/math/distributions';
import { taxaPor100mil, type TaxaResultado } from '@/lib/metodos/taxa-por-100mil';

const falha = (codigo: 'amostra-insuficiente' | 'entrada-invalida' | 'dominio-invalido', erro: string) => ({ ok: false as const, erro, codigo });
const positivo = (...v: number[]) => v.every(x => Number.isFinite(x) && x > 0);

/**
 * Poder de compra do salário mínimo (#5): salário real e horas de trabalho para uma cesta.
 * Fórmula: SM_real = SM × índice_base ÷ índice_atual; horas da cesta = cesta ÷ (SM ÷ 220); cestas por salário = SM ÷ cesta.
 * Premissas: nMinimo = 1 observação; salário, cesta e índices > 0 finitos (zero/lacuna → erro, nunca 0); salário e cesta devem estar no MESMO mês; 220 h/mês é a jornada de referência do DIEESE; índice é nível (ex.: INPC acumulado), não variação. Vedação: cesta básica não representa o consumo de toda família; poder de compra ≠ bem-estar nem causalidade de política salarial.
 * Referência: DIEESE (2016), Metodologia da Pesquisa Nacional da Cesta Básica de Alimentos, https://www.dieese.org.br/metodologia/metodologiaCestaBasica.pdf; IBGE, Nota técnica do INPC.
 */
export function poderCompraSalarioMinimo(salarioNominal: number, cestaReais: number, indiceBase: number, indiceAtual: number): ResultadoMatematico<{ salarioReal: number; horasTrabalhoCesta: number; cestasPorSalario: number }> {
  if (!positivo(salarioNominal, cestaReais, indiceBase, indiceAtual)) return falha('entrada-invalida', 'Salário, cesta e índices devem ser finitos e positivos.');
  return { ok: true, dados: { salarioReal: (salarioNominal * indiceBase) / indiceAtual, horasTrabalhoCesta: cestaReais / (salarioNominal / 220), cestasPorSalario: salarioNominal / cestaReais }, metodoId: 'poder-compra-salario-minimo', avisos: [] };
}

/**
 * Inflação pessoal (#6): Laspeyres com os pesos de gasto do leitor.
 * Fórmula: w_i = gasto_i ÷ Σ gasto; inflação pessoal (%) = Σ w_i × π_i.
 * Premissas: nMinimo = 1 item; gasto ≥ 0 finito com soma > 0; variação π_i finita e > −100 % (lacuna de preço não vira 0 % — o item deve ser omitido pelo chamador e o aviso mostra a cobertura); pesos fixos do período-base (Laspeyres), sem substituição de bens. Vedação: é a inflação da cesta informada, não o IPCA nem previsão; não generalizar a outras pessoas.
 * Referência: Office for National Statistics (2023), Personal inflation calculator, https://www.ons.gov.uk/economy/inflationandpriceindices/articles/personalinflationcalculator/2023-05-02; OIT/FMI/OCDE/Eurostat/ONU/Banco Mundial (2020), Consumer Price Index Manual, Cap. 1 e 15.
 */
export function inflacaoPessoalLaspeyres(itens: Array<{ gastoInicial: number; variacaoPct: number }>): ResultadoMatematico<{ inflacaoPct: number; pesos: number[]; gastoTotal: number }> {
  if (!itens.length) return falha('amostra-insuficiente', 'Informe ao menos um item.');
  if (!itens.every(i => Number.isFinite(i.gastoInicial) && i.gastoInicial >= 0 && Number.isFinite(i.variacaoPct) && i.variacaoPct > -100)) return falha('entrada-invalida', 'Gasto ≥ 0 e variação > −100 % finitos são obrigatórios.');
  const total = itens.reduce((a, i) => a + i.gastoInicial, 0);
  if (!(total > 0)) return falha('dominio-invalido', 'A soma dos gastos deve ser positiva.');
  const pesos = itens.map(i => i.gastoInicial / total);
  return { ok: true, dados: { inflacaoPct: pesos.reduce((a, w, k) => a + w * itens[k].variacaoPct, 0), pesos, gastoTotal: total }, metodoId: 'inflacao-pessoal', avisos: [] };
}

/**
 * Volatilidade eleitoral (#11): índice de Pedersen.
 * Fórmula: V = ½ · Σ_i |v_i,t − v_i,t−1|, com v em % de votos válidos.
 * Premissas: nMinimo = 1 partido; vetores de mesmo comprimento e mesma ordem de partidos (partido que não disputou entra com 0 % — ausência real de votos, não lacuna de dado); v ≥ 0 finito; aviso se a soma de um vetor desviar de 100 ± 1; sem tratamento de outliers; fusões/federações exigem harmonização prévia. Vedação: descreve a transferência líquida agregada de votos, não migração individual de eleitores nem causa da mudança.
 * Referência: Pedersen, M. N. (1979), The dynamics of European party systems: changing patterns of electoral volatility, European Journal of Political Research 7(1):1–26, https://doi.org/10.1111/j.1475-6765.1979.tb01276.x.
 */
export function volatilidadeEleitoralPedersen(votosAnterioresPct: number[], votosAtuaisPct: number[]): ResultadoMatematico<{ volatilidade: number; partidos: number; somaAnterior: number; somaAtual: number }> {
  if (votosAnterioresPct.length !== votosAtuaisPct.length || !votosAtuaisPct.length) return falha('entrada-invalida', 'Vetores devem ter o mesmo comprimento (≥ 1).');
  if (![...votosAnterioresPct, ...votosAtuaisPct].every(v => Number.isFinite(v) && v >= 0)) return falha('entrada-invalida', 'Percentuais devem ser finitos e não negativos.');
  const sa = votosAnterioresPct.reduce((a, v) => a + v, 0), sb = votosAtuaisPct.reduce((a, v) => a + v, 0);
  const avisos = [sa, sb].some(s => Math.abs(s - 100) > 1) ? ['A soma de percentuais de uma eleição difere de 100 ± 1: confira os partidos incluídos.'] : [];
  const volatilidade = 0.5 * votosAtuaisPct.reduce((a, v, i) => a + Math.abs(v - votosAnterioresPct[i]), 0);
  return { ok: true, dados: { volatilidade, partidos: votosAtuaisPct.length, somaAnterior: sa, somaAtual: sb }, metodoId: 'volatilidade-eleitoral', avisos };
}

/**
 * Aderência à uniforme (#15): qui-quadrado de Pearson sobre contagens de categorias (ex.: dezenas de uma loteria).
 * Fórmula: E = N ÷ k; χ² = Σ (O_i − E)² ÷ E, com gl = k − 1; p = P(χ²_gl ≥ χ²).
 * Premissas: nMinimo = 2 categorias e N > 0; contagens inteiras ≥ 0 finitas (categoria sem ocorrência = 0 observado, lacuna de dado é rejeitada); aviso se E < 5 (regra de Cochran: aproximação qui-quadrado inválida); sorteios independentes. Vedação: p-valor alto não prova que o sorteio é justo e p baixo não prova fraude; "números atrasados" não aumentam a chance futura (falácia do apostador).
 * Referência: Pearson, K. (1900), On the criterion that a given system of deviations from the probable in the case of a correlated system of variables is such that it can be reasonably supposed to have arisen from random sampling, Philosophical Magazine 50(302):157–175, https://doi.org/10.1080/14786440009463897.
 */
export function aderenciaUniformeQuiQuadrado(contagensObservadas: number[]): ResultadoMatematico<{ chiQuadrado: number; gl: number; pValor: number; esperado: number; total: number }> {
  const k = contagensObservadas.length;
  if (k < 2) return falha('amostra-insuficiente', 'São necessárias ao menos 2 categorias.');
  if (!contagensObservadas.every(c => Number.isInteger(c) && c >= 0)) return falha('entrada-invalida', 'Contagens devem ser inteiros ≥ 0.');
  const total = contagensObservadas.reduce((a, c) => a + c, 0);
  if (!(total > 0)) return falha('dominio-invalido', 'O total de ocorrências deve ser positivo.');
  const esperado = total / k;
  const chi = contagensObservadas.reduce((a, o) => a + (o - esperado) ** 2 / esperado, 0);
  return { ok: true, dados: { chiQuadrado: chi, gl: k - 1, pValor: quiQuadradoPValorSuperior(chi, k - 1), esperado, total }, metodoId: 'aderencia-loterias', avisos: esperado < 5 ? [`Frequência esperada ${esperado.toFixed(2)} < 5: aproximação qui-quadrado não confiável (regra de Cochran).`] : [] };
}

/**
 * Acessibilidade de moradia (#18): razão preço mediano ÷ renda anual domiciliar mediana (median multiple).
 * Fórmula: MM = preço mediano do imóvel ÷ renda domiciliar anual mediana; classes Demographia: ≤ 3,0 acessível; 3,1–4,0 moderadamente inacessível; 4,1–5,0 seriamente inacessível; > 5,0 severamente inacessível.
 * Premissas: nMinimo = 1 par (medianas já calculadas, preferencialmente com `medianaEstratificadaOficial`); ambas > 0 finitas; preço e renda do mesmo recorte territorial e ano; sem tratamento de outliers (medianas são robustas). Vedação: razão não mede capacidade de financiamento (juros, entrada, prazo); não é causal nem compara cidades com recortes de renda diferentes.
 * Referência: Demographia (2024), International Housing Affordability, https://www.demographia.com/; Eurostat et al. (2013), Handbook on Residential Property Prices Indices, https://doi.org/10.2785/34007.
 */
export function acessibilidadeMoradia(precoMedianoImovel: number, rendaAnualDomiciliarMediana: number): ResultadoMatematico<{ razao: number; classificacao: 'acessivel' | 'moderadamente-inacessivel' | 'seriamente-inacessivel' | 'severamente-inacessivel' }> {
  if (!positivo(precoMedianoImovel, rendaAnualDomiciliarMediana)) return falha('entrada-invalida', 'Preço e renda devem ser finitos e positivos.');
  const razao = precoMedianoImovel / rendaAnualDomiciliarMediana;
  const classificacao = razao <= 3 ? 'acessivel' : razao <= 4 ? 'moderadamente-inacessivel' : razao <= 5 ? 'seriamente-inacessivel' : 'severamente-inacessivel';
  return { ok: true, dados: { razao, classificacao }, metodoId: 'acessibilidade-moradia', avisos: [] };
}

/**
 * Incidência de dengue por 100 mil habitantes (#20) com IC de Poisson (Byar).
 * Fórmula: incidência = casos ÷ população × 100.000; IC de Poisson pela aproximação de Byar (via `taxaPor100mil`).
 * Premissas: nMinimo = 1 recorte; casos inteiros ≥ 0 (zero casos ≠ lacuna: dado ausente deve ser rejeitado antes), população > 0; nível 0,90/0,95/0,99; casos notificados subestimam a incidência real (subnotificação) e há atraso de notificação. Vedação: incidência não é risco individual nem prova de epidemia; nível de alerta exige o modelo InfoDengue completo.
 * Referência: Codeço, C. T. et al. (2018), InfoDengue: a nowcasting system for the surveillance of dengue fever transmission, bioRxiv, https://doi.org/10.1101/272906; Breslow, N. E.; Day, N. E. (1987), Statistical Methods in Cancer Research, vol. 2, IARC.
 */
export function incidenciaDenguePor100mil(casos: number, populacao: number, nivel = 0.95): ResultadoMatematico<TaxaResultado> {
  const t = taxaPor100mil(casos, populacao, nivel);
  if (!t) return falha('entrada-invalida', 'Casos inteiros ≥ 0, população > 0 e nível em {0,90; 0,95; 0,99} são obrigatórios.');
  return { ok: true, dados: t, metodoId: 'dengue-incidencia', avisos: ['Casos notificados: incidência sujeita a subnotificação e atraso de notificação.'] };
}
