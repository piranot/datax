/**
 * Contratos tipados de entrada/saída dos métodos do catálogo cuja execução ocorre no motor batch (Colab, Fase 3).
 * Aqui só ficam interfaces e as fichas metodológicas formais; nenhum cálculo roda neste módulo.
 */
import type { FichaMetodologica } from '@/lib/math/types';

/** #3 Inferência ecológica: entrada por seção (votos, perfil do entorno). */
export interface EntradaInferenciaEcologica { secoes: Array<{ id: string; votosCandidato: number; votosValidos: number; perfilEntorno: Record<string, number> }> }
export interface SaidaInferenciaEcologica { estimativas: Array<{ grupo: string; proporcao: number; inferior: number; superior: number }>; metodo: 'king-ei' | 'goodman'; avisoFalaciaEcologica: string }

/** #4 IVS/IDHM. */
export interface EntradaIvsIdhm { municipio: string; ano: number; indicadores: Record<string, number> }
export interface SaidaIvsIdhm { ivs: number; ivsDimensoes: { infraestruturaUrbana: number; capitalHumano: number; rendaTrabalho: number }; idhm: number; idhmDimensoes: { longevidade: number; educacao: number; renda: number } }

/** #7 X-13ARIMA-SEATS. */
export interface EntradaX13 { serie: Array<{ data: string; valor: number }>; periodo: 12 | 4; transformacao: 'auto' | 'log' | 'nenhuma' }
export interface SaidaX13 { dessazonalizada: Array<{ data: string; valor: number }>; fatoresSazonais: number[]; modeloArima: string; diagnosticosM: Record<string, number>; qualidadeQ: number }

/** #8 SPI e índices ETCCDI. */
export interface EntradaSpiEtccdi { chuvaMensalMm: Array<{ mes: string; mm: number | null }>; escalaMeses: 1 | 3 | 6 | 12; periodoReferencia: { inicio: string; fim: string } }
export interface SaidaSpiEtccdi { spi: Array<{ mes: string; valor: number | null; classe: string }>; rx1dayMm: number | null; cdd: number | null; r95pMm: number | null }

/** #9 Dinamismo econômico. */
export interface EntradaDinamismoEconomico { municipio: string; ano: number; empresasAtivas: number; empresasAbertas: number; empresasFechadas: number }
export interface SaidaDinamismoEconomico { natalidadePct: number; mortalidadePct: number; saldoLiquido: number }

/** #10 Cidades similares. */
export interface EntradaCidadesSimilares { municipios: Array<{ codigo: string; variaveis: Record<string, number> }>; k: number }
export interface SaidaCidadesSimilares { grupos: Array<{ grupo: number; municipios: string[] }>; vizinhos: Record<string, string[]>; distanciasWard: number[] }

/** #19 Capacidade de saúde. */
export interface EntradaCapacidadeSaude { municipio: string; competencia: string; leitosSus: number; medicos: number; populacao: number }
export interface SaidaCapacidadeSaude { leitosPorMilHab: number; medicosPorMilHab: number }

const REF_VEDACAO_PADRAO = 'Descrição estatística: não implica causalidade nem substitui a série oficial da fonte.';

/**
 * Fichas metodológicas formais dos 7 métodos executados no motor batch Colab (Fase 3).
 * Fórmula: cada ficha traz sua `formula` exata (#3 King/Goodman; #4 IVS e IDHM; #7 X-13ARIMA-SEATS; #8 SPI/ETCCDI; #9 natalidade/mortalidade; #10 Ward; #19 leitos e médicos por 1.000 hab.).
 * Premissas: cada ficha declara `nMinimo`, tratamento de outliers, hipóteses e vedações (correlação ≠ causalidade; R² ≠ probabilidade ou confiança); lacuna de dado nunca vira zero e o batch deve registrar `null`/quarentena.
 * Referência: King (1997), Goodman (1953); IPEA (2015) e PNUD/IPEA/FJP (2013); US Census Bureau (2017), Findley et al. (1998); McKee et al. (1993), WMO (2012), Zhang et al. (2011); IBGE (2022) e OCDE/Eurostat (2007); Ward (1963); Ministério da Saúde/DATASUS (CNES), Portaria GM/MS 1.101/2002 — detalhe em cada ficha.
 */
export const CONTRATOS_BATCH_COLAB: FichaMetodologica[] = [
  {
    id: 'inferencia-ecologica', nome: 'Inferência ecológica (voto por seção × perfil do entorno)', versao: '1.0.0',
    formula: 'Goodman: V_i = β_b·X_i + β_w·(1 − X_i) + ε_i (regressão ecológica); King (EI): β_i^b, β_i^w truncados normais bivariados com limites determinísticos de Duncan–Davis; estimativa por posterior.',
    premissas: { nMinimo: 30, tratamentoOutliers: 'Seções com 0 votos válidos são excluídas e listadas (lacuna não vira zero); seções atípicas são mantidas e sinalizadas.', hipoteses: ['Linearidade (Goodman) ou truncamento normal bivariado (King)', 'Ausência de efeito contextual não modelado'], vedacoes: ['Estimativa agregada NÃO é comportamento individual (falácia ecológica)', 'Correlação ≠ causalidade', 'Intervalo do modelo não é probabilidade de o voto individual ter ocorrido'] },
    citacoes: [
      { autor: 'King, G.', ano: 1997, obra: 'A Solution to the Ecological Inference Problem', publicacao: 'Princeton University Press', url: 'https://gking.harvard.edu/files/abs/part-abs.shtml' },
      { autor: 'Goodman, L. A.', ano: 1953, obra: 'Ecological regressions and behavior of individuals', publicacao: 'American Sociological Review 18(6):663–664', url: 'https://doi.org/10.2307/2088119', doi: '10.2307/2088119' },
    ],
  },
  {
    id: 'ivs-idhm', nome: 'Vulnerabilidade social (IVS) e IDHM', versao: '1.0.0',
    formula: 'IVS = (IVS_infraestrutura + IVS_capital_humano + IVS_renda_trabalho) ÷ 3, indicadores normalizados em [0, 1]; IDHM = (I_longevidade · I_educação · I_renda)^(1/3).',
    premissas: { nMinimo: 1, tratamentoOutliers: 'Indicadores normalizados entre mínimo e máximo normativos fixos do IPEA/PNUD (sem winsorização própria).', hipoteses: ['Pesos e limites normativos iguais para todos os municípios', 'Dados censitários do ano de referência'], vedacoes: ['Índice composto não identifica causa da vulnerabilidade', 'Não comparar anos com limites normativos diferentes', 'Não criar índice próprio: só IVS/IDHM oficiais'] },
    citacoes: [
      { autor: 'IPEA', ano: 2015, obra: 'Atlas da Vulnerabilidade Social nos Municípios Brasileiros', publicacao: 'Instituto de Pesquisa Econômica Aplicada', url: 'http://ivs.ipea.gov.br/' },
      { autor: 'PNUD; IPEA; Fundação João Pinheiro', ano: 2013, obra: 'Atlas do Desenvolvimento Humano no Brasil 2013', publicacao: 'PNUD Brasil', url: 'http://www.atlasbrasil.org.br/' },
    ],
  },
  {
    id: 'x13-arima-seats', nome: 'Ajuste sazonal X-13ARIMA-SEATS', versao: '1.0.0',
    formula: 'Série = Tendência-ciclo × Sazonal × Irregular (ou aditiva) após pré-ajuste regARIMA: φ(B)Φ(B^s)(1−B)^d(1−B^s)^D (y_t − x_tᵀβ) = θ(B)Θ(B^s)a_t; filtros X-11 ou SEATS.',
    premissas: { nMinimo: 36, tratamentoOutliers: 'Detecção automática de AO/LS/TC no regARIMA; outliers corrigidos explicitamente e listados.', hipoteses: ['Sazonalidade estável ou evolutiva suave', 'Série mensal/trimestral sem lacunas'], vedacoes: ['Ajuste sazonal não elimina choques nem prevê', 'Falha nos diagnósticos M/Q → quarentena, mantém última boa', 'Correlação ≠ causalidade'] },
    citacoes: [
      { autor: 'US Census Bureau', ano: 2017, obra: 'X-13ARIMA-SEATS Reference Manual', publicacao: 'US Census Bureau', url: 'https://www.census.gov/data/software/x13as.html' },
      { autor: 'Findley, D. F.; Monsell, B. C.; Bell, W. R.; Otto, M. C.; Chen, B.-C.', ano: 1998, obra: 'New capabilities and methods of the X-12-ARIMA seasonal-adjustment program', publicacao: 'Journal of Business & Economic Statistics 16(2):127–152', url: 'https://doi.org/10.1080/07350015.1998.10524743', doi: '10.1080/07350015.1998.10524743' },
    ],
  },
  {
    id: 'spi-etccdi', nome: 'Seca e chuva extrema (SPI e ETCCDI)', versao: '1.0.0',
    formula: 'SPI: acumulado em 1/3/6/12 meses ajustado à gama (α, β por máxima verossimilhança), H(x) = q + (1−q)G(x), SPI = Φ⁻¹(H); Rx1day = max RR_dia; CDD = maior sequência de dias com RR < 1 mm; R95p = Σ RR_dia > percentil 95 de dias úmidos.',
    premissas: { nMinimo: 360, tratamentoOutliers: 'Sem remoção; precipitação extrema é o objeto de estudo. Dias com dado ausente invalidam o mês (lacuna nunca vira 0 mm).', hipoteses: ['Período de referência ≥ 30 anos', 'Gama adequada à chuva acumulada'], vedacoes: ['SPI mede anomalia de chuva, não impacto hidrológico nem agrícola', 'Não atribuir evento a mudança climática individualmente', 'Correlação ≠ causalidade'] },
    citacoes: [
      { autor: 'McKee, T. B.; Doesken, N. J.; Kleist, J.', ano: 1993, obra: 'The relationship of drought frequency and duration to time scales', publicacao: 'Proceedings of the 8th Conference on Applied Climatology, AMS', url: 'https://etccdi.pacificclimate.org/list_27_indices.shtml' },
      { autor: 'World Meteorological Organization', ano: 2012, obra: 'Standardized Precipitation Index User Guide (WMO-No. 1090)', publicacao: 'WMO', url: 'https://library.wmo.int/idurl/4/39629' },
      { autor: 'Zhang, X. et al.', ano: 2011, obra: 'Indices for monitoring changes in extremes based on daily temperature and precipitation data', publicacao: 'WIREs Climate Change 2(6):851–870', url: 'https://doi.org/10.1002/wcc.147', doi: '10.1002/wcc.147' },
    ],
  },
  {
    id: 'dinamismo-economico', nome: 'Dinamismo econômico municipal', versao: '1.0.0',
    formula: 'natalidade = empresas abertas ÷ empresas ativas × 100; mortalidade = empresas encerradas ÷ empresas ativas × 100; saldo líquido = abertas − encerradas.',
    premissas: { nMinimo: 1, tratamentoOutliers: 'Sem remoção; municípios com poucas empresas ativas (< 30) recebem aviso de instabilidade.', hipoteses: ['Mesmo critério de empresa ativa em todos os municípios', 'Mesmo ano de referência'], vedacoes: ['Taxa de natalidade empresarial não mede qualidade nem sobrevivência dos negócios', 'Correlação ≠ causalidade', 'Ausência de registro não vira zero'] },
    citacoes: [
      { autor: 'IBGE', ano: 2022, obra: 'Demografia das Empresas e Estatísticas de Empreendedorismo', publicacao: 'Instituto Brasileiro de Geografia e Estatística', url: 'https://www.ibge.gov.br/estatisticas/economicas/comercio/9068-demografia-das-empresas.html' },
      { autor: 'OECD; Eurostat', ano: 2007, obra: 'Eurostat–OECD Manual on Business Demography Statistics', publicacao: 'OECD Publishing', url: 'https://doi.org/10.1787/9789264041882-en', doi: '10.1787/9789264041882-en' },
    ],
  },
  {
    id: 'cidades-similares', nome: 'Cidades similares (agrupamento hierárquico de Ward)', versao: '1.0.0',
    formula: 'z_ij = (x_ij − x̄_j) ÷ s_j; Ward: Δ(A,B) = (n_A·n_B ÷ (n_A + n_B))·‖c_A − c_B‖²; vizinhos = k menores distâncias euclidianas em z.',
    premissas: { nMinimo: 12, tratamentoOutliers: 'z-score com winsorização em ±3 documentada; município com variável ausente é excluído do agrupamento (lacuna nunca vira zero ou média silenciosa).', hipoteses: ['Mesmas variáveis e pesos iguais para todos os municípios', 'Variáveis em escala comparável após padronização'], vedacoes: ['Similaridade estatística ≠ equivalência de políticas ou causas', 'Agrupamento depende das variáveis escolhidas e deve ser publicado com elas', 'Não ranquear cidades por mérito'] },
    citacoes: [
      { autor: 'Ward, J. H.', ano: 1963, obra: 'Hierarchical grouping to optimize an objective function', publicacao: 'Journal of the American Statistical Association 58(301):236–244', url: 'https://doi.org/10.1080/01621459.1963.10500845', doi: '10.1080/01621459.1963.10500845' },
    ],
  },
  {
    id: 'capacidade-saude', nome: 'Capacidade de saúde: leitos e médicos por 1.000 habitantes', versao: '1.0.0',
    formula: 'leitos por mil = leitos SUS ÷ população × 1.000; médicos por mil = médicos ÷ população × 1.000.',
    premissas: { nMinimo: 1, tratamentoOutliers: 'Sem remoção; competência CNES e população do mesmo ano; município sem cadastro é lacuna, nunca zero.', hipoteses: ['Cadastro CNES atualizado', 'Médicos contados por vínculo, não por pessoa (possível dupla contagem)'], vedacoes: ['Razão não mede acesso, qualidade nem desfecho em saúde', 'Parâmetro assistencial é referência normativa, não meta causal', REF_VEDACAO_PADRAO] },
    citacoes: [
      { autor: 'Ministério da Saúde / DATASUS', ano: 2024, obra: 'Cadastro Nacional de Estabelecimentos de Saúde (CNES)', publicacao: 'DATASUS', url: 'http://cnes.datasus.gov.br/' },
      { autor: 'Ministério da Saúde', ano: 2002, obra: 'Portaria GM/MS nº 1.101, de 12 de junho de 2002 (parâmetros assistenciais do SUS)', publicacao: 'Biblioteca Virtual em Saúde (MS)', url: 'https://bvsms.saude.gov.br/bvs/saudelegis/gm/2002/prt1101_12_06_2002.html' },
    ],
  },
];
