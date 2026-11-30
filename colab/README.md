# DATAX — operação híbrida servidor ↔ Google Colab (`datax-colab-v1`)

O servidor não calcula os 7 métodos pesados; ele **exporta jobs**, o Colab **calcula** e o servidor **ingere** com checks.
Requisição de usuário nunca chama o Colab: a API serve só `colab-batches/<metodo>/latest.json`.

## Fluxo
1. **Exportar** (servidor): `npm run colab:export -- --metodo <id> --competencia 2026-10 --entrada entrada.json`
   → `colab-jobs/outbox/<jobId>.job.json` (atômico) + `colab-jobs/ledger/<jobId>.meta.json` (`pendente`, TTL 24 h).
2. **Levar** `outbox/` e `colab/datax_colab_runner.py` ao Drive; abrir `datax_colab_batch.ipynb` e rodar as células
   (ou, sem Colab: `python3 colab/datax_colab_runner.py --in <outbox> --out <inbox> [--ambiente local-batch]`).
3. **Ingerir** (servidor): `npm run colab:ingest -- --dir <inbox> --reconciliar-timeouts`.

## Segredo HMAC
Defina o mesmo `DATAX_COLAB_HMAC_SECRET` no servidor e nos *Secrets* do Colab. Com o segredo, o retorno é assinado
(`HMAC-SHA256` de `jobId:metodoId:sha256Entrada:sha256Saida`) e o servidor **exige** assinatura válida. Nunca grave o segredo no notebook.

## Garantias
- Hash canônico idêntico em TS e Python (`sort_keys`, sem espaços, números no formato do JS): `sha256Entrada` (job) e `sha256Saida` (retorno).
- Retorno só é promovido se passar `envelope`, `hash-entrada`, `hash-saida`, `assinatura-hmac`, `sem-nan` e o domínio matemático do contrato.
  Falha → `quarentena/colab-batches/`, **0 retentativas**, `latest.json` anterior intacto.
- Erro **transiente** do Colab ou timeout: retentativas após **15 min → 60 min → 240 min**, depois `esgotado` (quarentena definitiva).
  `tentativa` conta retentativas já agendadas (começa em 0; máximo 3).
- Caminhos confinados à raiz permitida; toda gravação é `tmp + rename/os.replace`.
- Lacuna nunca vira zero (SPI preserva `null`).

## Dependências
Servidor: **nenhuma** (stdlib Python 3.12). No Colab, `numpy/scipy/statsmodels` são usados automaticamente se presentes
(`scipy.stats.gamma`, `scipy.cluster.hierarchy.linkage(method="ward")`, `statsmodels.tsa.x13` com `x13as`); sem eles, o fallback determinístico roda igual.

## Contratos e entradas específicas
| Método | Observações |
|---|---|
| `inferencia-ecologica` | Goodman (1953) por grupo de `perfilEntorno` (frações em [0,1]), projetado nos limites de Duncan–Davis; seções sem votos válidos são excluídas. |
| `ivs-idhm` | `indicadores` deve trazer `ivsInfraestruturaUrbana`, `ivsCapitalHumano`, `ivsRendaTrabalho` ([0,1]) e `idhmLongevidade`, `idhmEducacao`, `idhmRenda` ((0,1]). |
| `x13-arima-seats` | Com `x13as` + statsmodels: X-13 oficial. Sem: decomposição clássica 2×m; **seus M/Q são aproximações do fallback** (`proxy_*`), e o `modeloArima` avisa. Mínimo 3·período observações. |
| `spi-etccdi` | Gama por mês do calendário (Thom 1958 ou scipy), massa de zeros q. Referência ≥ 360 meses válidos. **`rx1dayMm`, `cdd` e `r95pMm` saem `null`**: exigem chuva diária e o contrato só traz totais mensais. |
| `dinamismo-economico`, `capacidade-saude` | Fórmulas da ficha; divisor ≤ 0 → erro não transiente. |
| `cidades-similares` | z-score (desvio amostral, winsorização ±3) + Ward; `k` grupos disjuntos, ≤ 10 vizinhos, `distanciasWard` = alturas das n−1 fusões. Variável ausente em qualquer município rejeita o job. |
