<a id="portugues"></a>

# DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível

🇺🇸 **[English version below → jump to English](#english)** · 🇧🇷 Versão em Português logo abaixo.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 24](https://img.shields.io/badge/node-24-green.svg)](package.json)

**DATAX** é a plataforma de dados públicos do **PIRANOT** (EJUCA Comunicação, Marketing e Mídia Ltda.): motor estatístico reprodutível,
contratos de processamento em lote híbrido com **Google Colab**, especificação **OpenAPI v1** e conector **MCP** para dados oficiais brasileiros.
Canônico: <https://www.piranot.com.br/datax/>.

## Escopo e manifesto de rigor

- **Escopo estrito:** indicadores públicos oficiais (IBGE, Banco Central, Tesouro Nacional, TSE, ANP, DATASUS, InfoDengue e similares). Não é sistema interno de compras ou licitações.
- **Sem métricas inventadas:** só métodos publicados, com fórmula, n mínimo, incerteza e vedações explícitas em cada ficha (`lib/metodos/catalogo.ts`).
- **Mesmos parâmetros para todos** (cidades, lojas, órgãos, partidos); correlação ≠ causalidade; R² nunca é probabilidade.
- **Lacuna nunca vira zero:** dado ausente é `null` ou erro, jamais 0 (ex.: SPI preserva meses sem chuva medida como `null`).
- **Coleta 1×, serve do estado:** requisição de usuário nunca chama a fonte externa. Falha de qualidade → quarentena e a última versão boa continua no ar.

## Métodos: 23 em TypeScript + 7 contratos batch (Google Colab)

### 23 métodos ativos em TypeScript (`lib/math`, `lib/metodos`)

| Método | Fórmula | Referência |
|---|---|---|
| `taxa-por-100mil` | taxa = ocorrências ÷ população × 100.000; IC de Poisson (Byar) | Breslow & Day (1987), IARC |
| `poder-compra-salario-minimo` | SM real = SM × INPC_base ÷ INPC_t; horas da cesta = cesta ÷ (SM ÷ 220) | DIEESE (2016) |
| `inflacao-pessoal` | Laspeyres com pesos do leitor: Σ w_i × π_i | ONS (2023) |
| `volatilidade-eleitoral` | Pedersen = ½ Σ |v_t − v_t−1| | Pedersen (1979) |
| `proporcao-wilson` | IC de Wilson para p = x ÷ n | Wilson (1927), JASA |
| `concentracao-hhi-gini` | HHI = Σ s_i²; Gini pela curva de Lorenz | Hirschman (1945); CADE (Guia H) |
| `dispersao-preco-combustivel` | CV = s ÷ média; spread = (máx − mín) ÷ média | ANP (2020) |
| `aderencia-loterias` | χ² de Pearson contra a uniforme | Pearson (1900) |
| `correcao-monetaria` | F = Π(1 + i_t); V·F | BCB, Calculadora do Cidadão (2024) |
| `deflacao` | V_real = V_nominal × IPCA_base ÷ IPCA_t | IBGE (2024) |
| `acessibilidade-moradia` | preço mediano ÷ renda anual mediana | Demographia (2024) |
| `dengue-incidencia` | casos ÷ população × 100.000 | Codeço et al. (2018), InfoDengue |
| `juro-real` | r = (1 + i) ÷ (1 + π) − 1 | Fisher (1930) |
| `preco-hedonico` | ln(preço) = β₀ + Σ β_k·x_k + ε (MQO) | Rosen (1974), JPE |
| `mediana-estratificada` | pesos w_i = W_s ÷ n_s; mediana ponderada | Prasad & Richards (2008) |
| `dispersao-interquartil` | IQR = Q3 − Q1 (Tipo 7) | Hyndman & Fan (1996) |
| `media-geometrica-jevons` | P_J = exp(média ln p_t − média ln p_0) | OIT/FMI/OCDE/Eurostat (2020) |
| `outliers-mad` | M_i = 0,6745·(x_i − mediana) ÷ MAD; |M_i| > 3,5 | Iglewicz & Hoaglin (1993), NIST/ASQC |
| `correlacao-pearson` | r; IC por transformação de Fisher | Pearson (1896) |
| `correlacao-spearman` | ρ = Pearson dos postos; IC de Fieller–Hartley–Pearson | Spearman (1904); Fieller et al. (1957), Biometrika |
| `regressao-mqo` | β̂ = (ZᵀZ)⁻¹Zᵀy (QR); erros HC1 | White (1980), Econometrica |
| `decomposicao-sazonal-classica` | y = T + S + R (média móvel centrada) | Hyndman & Athanasopoulos (2021) |
| `suavizacao-holt` | ℓ_t = αy_t + (1−α)(ℓ_t−1 + b_t−1) | Holt (2004) |

### 7 contratos batch para Google Colab (`datax-colab-v1`)

| Método | Fórmula | Referência |
|---|---|---|
| `inferencia-ecologica` | Goodman: V = β_b·X + β_w·(1−X) + ε; limites de Duncan–Davis | Goodman (1953), ASR; King (1997) |
| `ivs-idhm` | IVS = média de 3 dimensões; IDHM = (I_L·I_E·I_R)^(1/3) | IPEA (2015); PNUD/IPEA/FJP (2013) |
| `x13-arima-seats` | regARIMA + filtros X-11/SEATS | US Census Bureau (2017); Findley et al. (1998), JBES |
| `spi-etccdi` | SPI = Φ⁻¹(q + (1−q)·G(x)); lacuna = null | McKee et al. (1993); WMO (2012); Zhang et al. (2011) |
| `dinamismo-economico` | natalidade = abertas ÷ ativas × 100; mortalidade idem | IBGE (2022); OCDE/Eurostat (2007) |
| `cidades-similares` | z-score + agrupamento de Ward | Ward (1963), JASA |
| `capacidade-saude` | leitos e médicos ÷ população × 1.000 | Ministério da Saúde/DATASUS; Portaria GM/MS 1.101/2002 |

Cada retorno do Colab é validado por hash SHA-256 canônico (idêntico em TypeScript e Python), assinatura HMAC opcional e checks de domínio matemático antes da promoção. Detalhes: [`colab/README.md`](colab/README.md).

## Arquitetura

```mermaid
flowchart LR
  A["Fontes Oficiais<br/>IBGE · BCB · Tesouro · TSE · ANP · DATASUS"] --> B["Staging & Qualidade<br/>checks → promoção ou quarentena"]
  B --> C["lib/math<br/>23 métodos TypeScript"]
  B --> D["Google Colab Batch<br/>7 contratos datax-colab-v1"]
  C --> E["API v1 & MCP<br/>OpenAPI 3.1 · 5 ferramentas"]
  D --> E
```

## Guia rápido em 60 segundos

```bash
npm install --no-audit --no-fund
npm test                  # 7 contratos E2E, HMAC, quarentena, idempotência, métodos
npm run demo:colab        # roda os 7 jobs de datasets/samples e valida cada retorno
npm run audit:secrets     # scanner anti-vazamento (0 achados esperado)
```

**Google Colab (1 clique):** abra [`colab/datax_colab_batch.ipynb`](colab/datax_colab_batch.ipynb) e execute a célula **0. Demonstração**; ela roda o runner sobre `datasets/samples/`.
Sem Colab: `python3 colab/datax_colab_runner.py --in datasets/samples --out /tmp/saida`.

Conteúdo: `lib/` (motor), `colab/` (runner e notebook), `datasets/` (amostras e [licenças de dados](datasets/LICENSE-DATA.md)), `openapi/openapi-v1.json`, `mcp/tools-schema.json`, `server.json`, [`docs/API-MCP-INTEGRATION.md`](docs/API-MCP-INTEGRATION.md).

## Como citar o DATAX / PIRANOT

**Crédito jornalístico:** *Fonte: DATAX / PIRANOT (<https://www.piranot.com.br/datax/>), com dados abertos de órgãos oficiais.*

**ABNT:** PIRANOT / EJUCA. **DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível.** Versão 1.0.0. Piracicaba: EJUCA Comunicação, Marketing e Mídia, 2026. Disponível em: https://www.piranot.com.br/datax/. Acesso em: dia mês ano.

**APA:** PIRANOT / EJUCA. (2026). *DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível* (Version 1.0.0) [Software]. https://www.piranot.com.br/datax/

**BibTeX:**

```bibtex
@software{piranot_datax_2026,
  author  = {{PIRANOT / EJUCA}},
  title   = {{DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível}},
  year    = {2026},
  version = {1.0.0},
  url     = {https://www.piranot.com.br/datax/},
  license = {MIT}
}
```

Veja também [`CITATION.cff`](CITATION.cff). Licença: [MIT](LICENSE) (código) e [`datasets/LICENSE-DATA.md`](datasets/LICENSE-DATA.md) (dados). Segurança: [`SECURITY.md`](SECURITY.md). Contribuição: [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

<a id="english"></a>

# DATAX — Data Journalism Platform and Reproducible Statistics

🇧🇷 [Voltar ao Português](#portugues)

**DATAX** is the public-data platform of **PIRANOT** (EJUCA Comunicação, Marketing e Mídia Ltda.): a reproducible statistical engine, hybrid batch contracts for
**Google Colab**, an **OpenAPI v1** specification and an **MCP** connector for official Brazilian data. Canonical site: <https://www.piranot.com.br/datax/>.

## Scope and rigor manifesto

- **Strict scope:** official public indicators (IBGE, Central Bank of Brazil, National Treasury, TSE, ANP, DATASUS, InfoDengue and alike). Not an internal procurement system.
- **No invented metrics:** only published methods, each with formula, minimum sample size, uncertainty and explicit prohibitions (`lib/metodos/catalogo.ts`).
- **Same parameters for everyone** (cities, stores, agencies, parties); correlation is not causation; R² is never a probability.
- **A gap never becomes zero:** missing data is `null` or an error, never 0 (e.g. SPI keeps months without a measurement as `null`).
- **Collect once, serve from state:** user requests never hit the external source. A failed quality check goes to quarantine and the last good version stays live.

## Methods: 23 in TypeScript + 7 Google Colab batch contracts

### 23 active TypeScript methods (`lib/math`, `lib/metodos`)

| Method | Formula | Reference |
|---|---|---|
| `taxa-por-100mil` | taxa = ocorrências ÷ população × 100.000; IC de Poisson (Byar) | Breslow & Day (1987), IARC |
| `poder-compra-salario-minimo` | SM real = SM × INPC_base ÷ INPC_t; horas da cesta = cesta ÷ (SM ÷ 220) | DIEESE (2016) |
| `inflacao-pessoal` | Laspeyres com pesos do leitor: Σ w_i × π_i | ONS (2023) |
| `volatilidade-eleitoral` | Pedersen = ½ Σ |v_t − v_t−1| | Pedersen (1979) |
| `proporcao-wilson` | IC de Wilson para p = x ÷ n | Wilson (1927), JASA |
| `concentracao-hhi-gini` | HHI = Σ s_i²; Gini pela curva de Lorenz | Hirschman (1945); CADE (Guia H) |
| `dispersao-preco-combustivel` | CV = s ÷ média; spread = (máx − mín) ÷ média | ANP (2020) |
| `aderencia-loterias` | χ² de Pearson contra a uniforme | Pearson (1900) |
| `correcao-monetaria` | F = Π(1 + i_t); V·F | BCB, Calculadora do Cidadão (2024) |
| `deflacao` | V_real = V_nominal × IPCA_base ÷ IPCA_t | IBGE (2024) |
| `acessibilidade-moradia` | preço mediano ÷ renda anual mediana | Demographia (2024) |
| `dengue-incidencia` | casos ÷ população × 100.000 | Codeço et al. (2018), InfoDengue |
| `juro-real` | r = (1 + i) ÷ (1 + π) − 1 | Fisher (1930) |
| `preco-hedonico` | ln(preço) = β₀ + Σ β_k·x_k + ε (MQO) | Rosen (1974), JPE |
| `mediana-estratificada` | pesos w_i = W_s ÷ n_s; mediana ponderada | Prasad & Richards (2008) |
| `dispersao-interquartil` | IQR = Q3 − Q1 (Tipo 7) | Hyndman & Fan (1996) |
| `media-geometrica-jevons` | P_J = exp(média ln p_t − média ln p_0) | OIT/FMI/OCDE/Eurostat (2020) |
| `outliers-mad` | M_i = 0,6745·(x_i − mediana) ÷ MAD; |M_i| > 3,5 | Iglewicz & Hoaglin (1993), NIST/ASQC |
| `correlacao-pearson` | r; IC por transformação de Fisher | Pearson (1896) |
| `correlacao-spearman` | ρ = Pearson dos postos; IC de Fieller–Hartley–Pearson | Spearman (1904); Fieller et al. (1957), Biometrika |
| `regressao-mqo` | β̂ = (ZᵀZ)⁻¹Zᵀy (QR); erros HC1 | White (1980), Econometrica |
| `decomposicao-sazonal-classica` | y = T + S + R (média móvel centrada) | Hyndman & Athanasopoulos (2021) |
| `suavizacao-holt` | ℓ_t = αy_t + (1−α)(ℓ_t−1 + b_t−1) | Holt (2004) |

### 7 Google Colab batch contracts (`datax-colab-v1`)

| Method | Formula | Reference |
|---|---|---|
| `inferencia-ecologica` | Goodman: V = β_b·X + β_w·(1−X) + ε; limites de Duncan–Davis | Goodman (1953), ASR; King (1997) |
| `ivs-idhm` | IVS = média de 3 dimensões; IDHM = (I_L·I_E·I_R)^(1/3) | IPEA (2015); PNUD/IPEA/FJP (2013) |
| `x13-arima-seats` | regARIMA + filtros X-11/SEATS | US Census Bureau (2017); Findley et al. (1998), JBES |
| `spi-etccdi` | SPI = Φ⁻¹(q + (1−q)·G(x)); lacuna = null | McKee et al. (1993); WMO (2012); Zhang et al. (2011) |
| `dinamismo-economico` | natalidade = abertas ÷ ativas × 100; mortalidade idem | IBGE (2022); OCDE/Eurostat (2007) |
| `cidades-similares` | z-score + agrupamento de Ward | Ward (1963), JASA |
| `capacidade-saude` | leitos e médicos ÷ população × 1.000 | Ministério da Saúde/DATASUS; Portaria GM/MS 1.101/2002 |

Every Colab return is checked by a canonical SHA-256 hash (identical in TypeScript and Python), an optional HMAC signature and mathematical-domain checks before promotion. See [`colab/README.md`](colab/README.md).

## Architecture

```mermaid
flowchart LR
  A["Official Sources<br/>IBGE · BCB · Treasury · TSE · ANP · DATASUS"] --> B["Staging & Quality<br/>checks → promote or quarantine"]
  B --> C["lib/math<br/>23 TypeScript methods"]
  B --> D["Google Colab Batch<br/>7 datax-colab-v1 contracts"]
  C --> E["API v1 & MCP<br/>OpenAPI 3.1 · 5 tools"]
  D --> E
```

## 60-second quick start

```bash
npm install --no-audit --no-fund
npm test                  # 7 E2E contracts, HMAC, quarantine, idempotency, methods
npm run demo:colab        # runs the 7 jobs in datasets/samples and validates each result
npm run audit:secrets     # anti-leak scanner (0 findings expected)
```

**Google Colab (one click):** open [`colab/datax_colab_batch.ipynb`](colab/datax_colab_batch.ipynb) and run cell **0. Demonstração**; it runs the runner over `datasets/samples/`.
Without Colab: `python3 colab/datax_colab_runner.py --in datasets/samples --out /tmp/out`.

Contents: `lib/` (engine), `colab/` (runner and notebook), `datasets/` (samples and [data licences](datasets/LICENSE-DATA.md)), `openapi/openapi-v1.json`, `mcp/tools-schema.json`, `server.json`, [`docs/API-MCP-INTEGRATION.md`](docs/API-MCP-INTEGRATION.md).

## How to cite DATAX / PIRANOT

**Journalistic credit:** *Source: DATAX / PIRANOT (<https://www.piranot.com.br/datax/>), based on open data from official bodies.*

**APA:** PIRANOT / EJUCA. (2026). *DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível* (Version 1.0.0) [Software]. https://www.piranot.com.br/datax/

**ABNT:** PIRANOT / EJUCA. **DATAX — Plataforma de Jornalismo de Dados e Estatística Reprodutível.** Version 1.0.0. Piracicaba: EJUCA Comunicação, Marketing e Mídia, 2026. Available at: https://www.piranot.com.br/datax/.

**BibTeX:** same entry as in the Portuguese section above / mesmo registro da seção em Português; see also [`CITATION.cff`](CITATION.cff).

License: [MIT](LICENSE) (code) and [`datasets/LICENSE-DATA.md`](datasets/LICENSE-DATA.md) (data). Security: [`SECURITY.md`](SECURITY.md). Contributing: [`CONTRIBUTING.md`](CONTRIBUTING.md).
