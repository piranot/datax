/**
 * Catálogo de métodos do DataX (cruzamentos e derivados). Só método científico ou oficial publicado, com referência citável:
 * o DataX não cria metodologia nem usa método proprietário. O #2 (índice próprio de custo de vida) está fora por decisão de 28/10/2026.
 * `tipo` é o rótulo do resultado (observado | derivado | projecao); `incerteza` diz que intervalo acompanha o número.
 * `implementado` só é true quando `executar` está ligado a uma função pura testada contra o exemplo da referência.
 * Fórmula: cada item traz sua `formula` exata; Premissas e vedações estão no JSDoc da função ligada em `lib/math/*` e `lib/metodos/*`;
 * Referência: cada item traz `referencia` (autor, ano, publicação, URL/DOI) e nenhum método é proprietário.
 */
import { proporcaoWilson } from '@/lib/metodos/proporcao-wilson';
import { taxaPor100mil } from '@/lib/metodos/taxa-por-100mil';
import { deflacionar } from '@/lib/metodos/deflacao';
import { juroReal } from '@/lib/metodos/juro-real';
import { corrigir } from '@/lib/metodos/correcao';
import { poderCompraSalarioMinimo, inflacaoPessoalLaspeyres, volatilidadeEleitoralPedersen, aderenciaUniformeQuiQuadrado, acessibilidadeMoradia, incidenciaDenguePor100mil } from '@/lib/math/applied-catalog';
import { concentracaoHhiGini, dispersaoInterquartil, mediaGeometricaJevons, filtrarOutliersMad } from '@/lib/math/dispersion';
import { medianaEstratificadaOficial } from '@/lib/math/stratified-quantiles';
import { correlacaoPearson, correlacaoSpearman } from '@/lib/math/correlation';
import { regressaoMultiplaMqo, regressaoHedonicaLogLinear } from '@/lib/math/regression';
import { decomposicaoSazonalClassica, suavizacaoHoltLinear } from '@/lib/math/timeseries';

export type TipoResultado = 'observado' | 'derivado' | 'projecao';
export type Incerteza = 'nenhuma' | 'wilson' | 'poisson' | 'intervalo-modelo';

export interface Referencia {
  autor: string;
  ano: number;
  /** Revista, livro ou órgão que publicou. */
  publicacao: string;
  url: string;
  doi?: string;
}

export interface Metodo {
  id: string;
  /** Número em ref/DATAX-CRUZAMENTOS.md §1; ausente nos acréscimos posteriores. */
  numero?: number;
  nome: string;
  formula: string;
  referencia: Referencia;
  versao: string;
  tipo: TipoResultado;
  incerteza: Incerteza;
  /** Ids de dataset do catálogo (lib/catalog.ts) que o método aceita como entrada; vazio = ainda sem dataset no ar. */
  compat: string[];
  implementado: boolean;
  /** Função pura ligada, quando `implementado`. */
  executar?: (...args: never[]) => unknown;
}

const r = (autor: string, ano: number, publicacao: string, url: string, doi?: string): Referencia => ({ autor, ano, publicacao, url, ...(doi ? { doi } : {}) });

/**
 * Catálogo de métodos (23 implementados): lista imutável de fichas com fórmula e referência.
 * Fórmula: texto exato em `formula` de cada item.
 * Premissas: nMinimo, outliers, empates, lacunas (nunca zero) e vedações (correlação ≠ causalidade; R² ≠ probabilidade ou confiança) estão no JSDoc da função em `executar`.
 * Referência: campo `referencia` de cada item (autor, ano, publicação, URL/DOI).
 */
export const METODOS: Metodo[] = [
  { id: 'taxa-por-100mil', numero: 1, nome: 'Taxa por 100 mil habitantes', formula: 'taxa = ocorrências ÷ população × 100.000; IC de Poisson (Byar)', referencia: r('Breslow, N. E.; Day, N. E.', 1987, 'Statistical Methods in Cancer Research, vol. 2 (IARC Scientific Publications 82)', 'https://publications.iarc.who.int/Book-And-Report-Series/Iarc-Scientific-Publications/Statistical-Methods-In-Cancer-Research-Volume-II-The-Design-And-Analysis-Of-Cohort-Studies-1987'), versao: '1.0.0', tipo: 'derivado', incerteza: 'poisson', compat: ['seguranca-ssp-sp', 'sinesp-vde', 'saude-arboviroses'], implementado: true, executar: taxaPor100mil },
  { id: 'inferencia-ecologica', numero: 3, nome: 'Inferência ecológica (voto por seção × perfil do entorno)', formula: 'Modelo de King (1997) e extensões hierárquicas; baseline de Goodman (1953)', referencia: r('King, G.', 1997, 'A Solution to the Ecological Inference Problem, Princeton University Press', 'https://gking.harvard.edu/files/abs/part-abs.shtml'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: ['eleicoes-2026-secoes'], implementado: false },
  { id: 'ivs-idhm', numero: 4, nome: 'Vulnerabilidade social (IVS) e IDHM', formula: 'IVS = média de 3 dimensões (16 indicadores normalizados 0–1); IDHM = média geométrica de longevidade, educação e renda', referencia: r('IPEA', 2015, 'Atlas da Vulnerabilidade Social nos Municípios Brasileiros', 'http://ivs.ipea.gov.br/'), versao: '1.0.0', tipo: 'observado', incerteza: 'nenhuma', compat: [], implementado: false },
  { id: 'poder-compra-salario-minimo', numero: 5, nome: 'Poder de compra do salário mínimo', formula: 'SM real = SM × INPC_base ÷ INPC_t; horas da cesta = cesta ÷ (SM ÷ 220)', referencia: r('DIEESE', 2016, 'Metodologia da Pesquisa Nacional da Cesta Básica de Alimentos', 'https://www.dieese.org.br/metodologia/metodologiaCestaBasica.pdf'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['precos-inflacao-cambio', 'indices-correcao'], implementado: true, executar: poderCompraSalarioMinimo },
  { id: 'inflacao-pessoal', numero: 6, nome: 'Inflação pessoal (cesta do leitor)', formula: 'Laspeyres com pesos do leitor: Σ w_i × π_i, w_i = gasto_i ÷ Σ gasto', referencia: r('Office for National Statistics', 2023, 'Personal inflation calculator', 'https://www.ons.gov.uk/economy/inflationandpriceindices/articles/personalinflationcalculator/2023-05-02'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['precos-inflacao-cambio'], implementado: true, executar: inflacaoPessoalLaspeyres },
  { id: 'x13-arima-seats', numero: 7, nome: 'Ajuste sazonal X-13ARIMA-SEATS', formula: 'Decomposição sazonal com modelo ARIMA e filtros SEATS/X-11', referencia: r('US Census Bureau', 2017, 'X-13ARIMA-SEATS Reference Manual', 'https://www.census.gov/data/software/x13as.html'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: ['precos-inflacao-cambio', 'loterias-caixa'], implementado: false },
  { id: 'spi-etccdi', numero: 8, nome: 'Seca e chuva extrema (SPI e ETCCDI)', formula: 'SPI: chuva acumulada em 1/3/6 meses ajustada à gama e transformada em z; índices Rx1day, CDD, R95p', referencia: r('McKee, T. B.; Doesken, N. J.; Kleist, J.', 1993, 'Proceedings of the 8th Conference on Applied Climatology, AMS', 'https://etccdi.pacificclimate.org/list_27_indices.shtml'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: ['clima-piracicaba'], implementado: false },
  { id: 'dinamismo-economico', numero: 9, nome: 'Dinamismo econômico municipal', formula: 'natalidade = empresas abertas ÷ ativas × 100; mortalidade idem; saldo líquido', referencia: r('IBGE', 2022, 'Demografia das Empresas e Estatísticas de Empreendedorismo', 'https://www.ibge.gov.br/estatisticas/economicas/comercio/9068-demografia-das-empresas.html'), versao: '1.0.0', tipo: 'observado', incerteza: 'nenhuma', compat: [], implementado: false },
  { id: 'cidades-similares', numero: 10, nome: 'Cidades similares (agrupamento)', formula: 'z-score das variáveis; agrupamento hierárquico de Ward; vizinhos = 10 mais próximos', referencia: r('Ward, J. H.', 1963, 'Journal of the American Statistical Association 58(301):236–244', 'https://doi.org/10.1080/01621459.1963.10500845', '10.1080/01621459.1963.10500845'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['contas-municipais'], implementado: false },
  { id: 'volatilidade-eleitoral', numero: 11, nome: 'Volatilidade eleitoral e swing por seção', formula: 'Pedersen = ½ Σ |v_i,t − v_i,t−1|; swing = Δ margem', referencia: r('Pedersen, M. N.', 1979, 'European Journal of Political Research 7(1):1–26', 'https://doi.org/10.1111/j.1475-6765.1979.tb01276.x', '10.1111/j.1475-6765.1979.tb01276.x'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['eleicoes-2026-secoes'], implementado: true, executar: volatilidadeEleitoralPedersen },
  { id: 'proporcao-wilson', numero: 12, nome: 'Proporção com intervalo de Wilson (abstenção, brancos e nulos)', formula: 'p = x ÷ n; IC = (p + z²/2n ± z·√(p(1−p)/n + z²/4n²)) ÷ (1 + z²/n)', referencia: r('Wilson, E. B.', 1927, 'Journal of the American Statistical Association 22(158):209–212', 'https://doi.org/10.1080/01621459.1927.10502953', '10.1080/01621459.1927.10502953'), versao: '1.0.0', tipo: 'derivado', incerteza: 'wilson', compat: ['eleicoes-2026-secoes'], implementado: true, executar: proporcaoWilson },
  { id: 'concentracao-hhi-gini', numero: 13, nome: 'Concentração: HHI e Gini', formula: 'HHI = Σ s_i²; Gini pela curva de Lorenz', referencia: r('Hirschman, A. O.', 1945, 'National Power and the Structure of Foreign Trade, University of California Press', 'https://www.gov.br/cade/pt-br'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['eleicoes-2026-secoes', 'combustiveis'], implementado: true, executar: concentracaoHhiGini },
  { id: 'dispersao-preco-combustivel', numero: 14, nome: 'Dispersão de preço de combustível na cidade', formula: 'CV = desvio-padrão ÷ média; spread = (máx − mín) ÷ média', referencia: r('ANP', 2020, 'Levantamento de Preços de Combustíveis: metodologia', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['combustiveis'], implementado: true, executar: dispersaoInterquartil },
  { id: 'aderencia-loterias', numero: 15, nome: 'Loterias: aderência à uniforme e atraso', formula: 'χ² de Pearson contra a uniforme; atraso = concursos desde a última saída', referencia: r('Pearson, K.', 1900, 'Philosophical Magazine, série 5, 50(302):157–175', 'https://doi.org/10.1080/14786440009463897', '10.1080/14786440009463897'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['loterias-caixa'], implementado: true, executar: aderenciaUniformeQuiQuadrado },
  { id: 'correcao-monetaria', numero: 16, nome: 'Correção monetária e fator acumulado', formula: 'F = Π(1 + i_t); valor corrigido = V × F', referencia: r('Banco Central do Brasil', 2024, 'Calculadora do Cidadão', 'https://www3.bcb.gov.br/CALCIDADAO/'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['indices-correcao', 'precos-inflacao-cambio'], implementado: true, executar: corrigir },
  { id: 'deflacao', numero: 17, nome: 'Valores reais (deflacionamento)', formula: 'V_real,t = V_nominal,t × (IPCA_base ÷ IPCA_t)', referencia: r('IBGE', 2024, 'Nota técnica do Índice Nacional de Preços ao Consumidor Amplo (IPCA)', 'https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['indices-correcao', 'contas-municipais', 'precos-inflacao-cambio'], implementado: true, executar: deflacionar },
  { id: 'acessibilidade-moradia', numero: 18, nome: 'Acessibilidade de moradia (price-to-income)', formula: 'preço mediano do imóvel ÷ renda domiciliar anual mediana', referencia: r('Demographia', 2024, 'International Housing Affordability', 'https://www.demographia.com/'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['imoveis', 'credito-imobiliario'], implementado: true, executar: acessibilidadeMoradia },
  { id: 'capacidade-saude', numero: 19, nome: 'Capacidade de saúde: leitos e profissionais por 1.000 hab.', formula: 'leitos SUS ÷ população × 1.000; médicos ÷ população × 1.000', referencia: r('Ministério da Saúde / DATASUS', 2024, 'Cadastro Nacional de Estabelecimentos de Saúde (CNES)', 'http://cnes.datasus.gov.br/'), versao: '1.0.0', tipo: 'observado', incerteza: 'nenhuma', compat: [], implementado: false },
  { id: 'dengue-incidencia', numero: 20, nome: 'Dengue: incidência por 100 mil e nível de alerta', formula: 'incidência = casos ÷ população × 100.000 por semana epidemiológica', referencia: r('Codeço, C. T. et al.', 2018, 'InfoDengue: a nowcasting system for the surveillance of dengue fever transmission (bioRxiv)', 'https://doi.org/10.1101/272906', '10.1101/272906'), versao: '1.0.0', tipo: 'derivado', incerteza: 'poisson', compat: ['saude-arboviroses'], implementado: true, executar: incidenciaDenguePor100mil },
  // Acréscimos fora da lista numerada de DATAX-CRUZAMENTOS §1.
  { id: 'juro-real', nome: 'Juro real ex-post (Fisher)', formula: 'r = (1 + i) ÷ (1 + π) − 1', referencia: r('Fisher, I.', 1930, 'The Theory of Interest, Macmillan', 'https://oll.libertyfund.org/titles/fisher-the-theory-of-interest'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['indices-correcao', 'precos-inflacao-cambio'], implementado: true, executar: juroReal },
  { id: 'preco-hedonico', nome: 'Preço hedônico (valor de atributos de um bem composto)', formula: 'ln(preço) = β₀ + Σ β_k·atributo_k + ε, estimado por mínimos quadrados; β_k é o preço implícito do atributo', referencia: r('Rosen, S.', 1974, 'Journal of Political Economy 82(1):34–55', 'https://doi.org/10.1086/260169', '10.1086/260169'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: ['imoveis'], implementado: true, executar: regressaoHedonicaLogLinear },
  // Métodos de `lib/math` adicionados fora da lista numerada, todos implementados e testados contra valores certificados (NIST/R/literatura).
  { id: 'mediana-estratificada', nome: 'Mediana estratificada de preços (pesos fixos do período-base)', formula: 'w_i = max(W_s; 0,0005) ÷ n_s; posição central (Σw_anteriores + w_i/2) ÷ Σw; interpolação linear', referencia: r('Prasad, N.; Richards, A.', 2008, 'Journal of Real Estate Research 30(1):45–72', 'https://www.tandfonline.com/loi/rjer20'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['imoveis'], implementado: true, executar: medianaEstratificadaOficial },
  { id: 'dispersao-interquartil', nome: 'Dispersão interquartil e coeficiente de variação', formula: 'IQR = Q3 − Q1 (Tipo 7 de Hyndman & Fan); CV = s ÷ x̄; spread = (máx − mín) ÷ x̄', referencia: r('Hyndman, R. J.; Fan, Y.', 1996, 'The American Statistician 50(4):361–365', 'https://doi.org/10.1080/00031305.1996.10473566', '10.1080/00031305.1996.10473566'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['combustiveis', 'imoveis'], implementado: true, executar: dispersaoInterquartil },
  { id: 'media-geometrica-jevons', nome: 'Média geométrica de preços (índice elementar de Jevons)', formula: 'P_J = exp(média ln p_t − média ln p_0)', referencia: r('OIT/FMI/OCDE/Eurostat/ONU/Banco Mundial', 2020, 'Consumer Price Index Manual: Concepts and Methods, Cap. 6', 'https://www.imf.org/en/Data/Statistics/cpi-manual'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['combustiveis', 'precos-inflacao-cambio'], implementado: true, executar: mediaGeometricaJevons },
  { id: 'outliers-mad', nome: 'Outliers pelo escore Z modificado (MAD)', formula: 'M_i = 0,6745·(x_i − mediana) ÷ MAD; outlier se |M_i| > 3,5; fallback 1,2533·meanAD se MAD = 0', referencia: r('Iglewicz, B.; Hoaglin, D. C.', 1993, 'How to Detect and Handle Outliers, ASQC Basic References in Quality Control vol. 16', 'https://www.itl.nist.gov/div898/handbook/eda/section3/eda35h.htm'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: [], implementado: true, executar: filtrarOutliersMad },
  { id: 'correlacao-pearson', nome: 'Correlação de Pearson com IC de Fisher', formula: 'r = Σ(x−x̄)(y−ȳ) ÷ √(Σ(x−x̄)²Σ(y−ȳ)²); IC = tanh(atanh r ± z/√(n−3))', referencia: r('Pearson, K.', 1896, 'Philosophical Transactions of the Royal Society A 187:253–318', 'https://doi.org/10.1098/rsta.1896.0007', '10.1098/rsta.1896.0007'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: [], implementado: true, executar: correlacaoPearson },
  { id: 'correlacao-spearman', nome: 'Correlação de postos de Spearman com IC de Fieller', formula: 'ρ = Pearson dos postos médios; IC = tanh(atanh ρ ± z·√(1,06/(n−3)))', referencia: r('Spearman, C.', 1904, 'American Journal of Psychology 15(1):72–101', 'https://doi.org/10.2307/1412159', '10.2307/1412159'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: [], implementado: true, executar: correlacaoSpearman },
  { id: 'regressao-mqo', nome: 'Regressão linear por mínimos quadrados (QR, EP clássico e HC1)', formula: 'β̂ = (ZᵀZ)⁻¹Zᵀy via QR de Householder; HC1 = n/(n−p)·(ZᵀZ)⁻¹(Σu²zzᵀ)(ZᵀZ)⁻¹', referencia: r('White, H.', 1980, 'Econometrica 48(4):817–838', 'https://doi.org/10.2307/1912934', '10.2307/1912934'), versao: '1.0.0', tipo: 'derivado', incerteza: 'intervalo-modelo', compat: [], implementado: true, executar: regressaoMultiplaMqo },
  { id: 'decomposicao-sazonal-classica', nome: 'Decomposição sazonal clássica (aditiva e multiplicativa)', formula: 'y = T + S + R (ou T × S × R) com T = média móvel centrada de ordem m', referencia: r('Hyndman, R. J.; Athanasopoulos, G.', 2021, 'Forecasting: Principles and Practice, 3ª ed., §3.4, OTexts', 'https://otexts.com/fpp3/classical-decomposition.html'), versao: '1.0.0', tipo: 'derivado', incerteza: 'nenhuma', compat: ['precos-inflacao-cambio'], implementado: true, executar: decomposicaoSazonalClassica },
  { id: 'suavizacao-holt', nome: 'Suavização exponencial linear de Holt (projeção)', formula: 'ℓ_t = αy_t + (1−α)(ℓ_{t−1}+b_{t−1}); b_t = β(ℓ_t−ℓ_{t−1}) + (1−β)b_{t−1}; ŷ_{t+h} = ℓ_t + h·b_t', referencia: r('Holt, C. C.', 2004, 'International Journal of Forecasting 20(1):5–10 (original de 1957)', 'https://doi.org/10.1016/j.ijforecast.2003.09.015', '10.1016/j.ijforecast.2003.09.015'), versao: '1.0.0', tipo: 'projecao', incerteza: 'intervalo-modelo', compat: ['precos-inflacao-cambio'], implementado: true, executar: suavizacaoHoltLinear },
];

/**
 * Busca um método do catálogo pelo id.
 * Fórmula: lookup exato id → Metodo (sem normalização).
 * Premissas: nMinimo = não se aplica; id inexistente → undefined (nunca um método padrão).
 * Referência: contrato do catálogo em `lib/metodos/catalogo.ts` e DATAX-CRUZAMENTOS §1.
 */
export const metodoPorId = (id: string): Metodo | undefined => METODOS.find(m => m.id === id);
