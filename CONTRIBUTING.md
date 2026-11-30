# Contributing / Contribuindo

Thanks for helping. / Obrigado por contribuir.

## Rules / Regras

1. **Published methods only.** New statistics must cite an official or peer-reviewed source (IBGE, BCB, IPEA, DIEESE, ANP, NIST, journals)
   with formula, minimum sample size, uncertainty and prohibitions. No invented indices; no R² as probability; no causal claims.
   / **Somente métodos publicados**, com fonte, fórmula, n mínimo, incerteza e vedações.
2. **Gaps never become zero.** Missing data stays `null` or is an error. / Lacuna nunca vira zero.
3. **Same parameters for everyone** (cities, stores, agencies, parties). / Mesmos parâmetros para todos.
4. **Zero runtime dependencies**; dev tooling only. / Zero dependências de runtime.
5. **No internal data**: no server paths, hosts, IPs, credentials, retailer names in price samples.

## Workflow

```bash
npm install --no-audit --no-fund
npm run typecheck && npm test && npm run demo:colab && npm run audit:secrets
```

All four must pass before a pull request. Write tests next to the change (`tests/`), keep PRs focused, and describe the method reference in the PR.

By contributing you agree your work is released under the MIT License (code) and respects `datasets/LICENSE-DATA.md` (data).
