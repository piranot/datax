# Data licensing / Licenciamento dos dados

The code in this repository is MIT-licensed (see `../LICENSE`). The data below keeps the licence of its original publisher.
O código é MIT; os dados mantêm a licença do publicador original.

| Fonte / Source | Licença / Licence | Uso neste repositório |
|---|---|---|
| Banco Central do Brasil — Pix (Estatísticas) | ODbL 1.0 (Open Database License) | Referência de métodos; sem cópia de base |
| BCB SGS (IPCA 433 e demais) / IBGE | Dados abertos (Política de Dados Abertos, Decreto 8.777/2016) | `series-ipca-2024-ibge.json` |
| Tesouro Nacional — Siconfi | Dados abertos | `siconfi-piracicaba-dca-amostra.json` (recorte da DCA, exercício 2023) |
| IBGE (Censo, SIDRA, malhas) | Dados abertos | Códigos de município (ex.: Piracicaba `3538709`) |
| TSE — Dados Abertos | Dados abertos (CC BY) | Referência de métodos eleitorais |
| InfoDengue, ANP, DATASUS | Dados abertos | Referência de métodos |

## Amostras sintéticas / Synthetic samples

Os jobs `datasets/samples/0*.job.json` e `precos-cesta-anonima-piracicaba.json` são
**sintéticos ou ilustrativos**, criados para demonstrar o protocolo `datax-colab-v1` e `lib/math`. **Não são medições oficiais**
e não devem ser citados como dado oficial. Os valores do SPI, da série X-13 e das seções eleitorais são gerados por um PRNG determinístico.
As amostras de preços usam apenas "aplicativo A" e "aplicativo B"; não há nomes de varejistas ou vendedores. Licença das amostras sintéticas: CC0.

## Attribution / Atribuição recomendada

> Fonte: DATAX / PIRANOT (https://www.piranot.com.br/datax/), a partir de dados abertos de IBGE, Banco Central, Tesouro Nacional e demais órgãos oficiais citados.

> Source: DATAX / PIRANOT (https://www.piranot.com.br/datax/), based on open data from IBGE, Banco Central do Brasil, Tesouro Nacional and the other official bodies cited.
