# DATAX — API v1 & MCP integration guide

Spec files: [`openapi/openapi-v1.json`](../openapi/openapi-v1.json) (OpenAPI 3.1.0), [`mcp/tools-schema.json`](../mcp/tools-schema.json) (MCP `2025-06-18`), [`server.json`](../server.json) (MCP registry).

- REST base URL: `https://www.piranot.com.br/datax/api/v1`
- MCP endpoint (streamable HTTP): `https://www.piranot.com.br/datax/mcp`
- Auth: `Authorization: Bearer <DATAX_API_KEY>` **or** `X-Api-Key: <DATAX_API_KEY>`
- Every response carries `fonte`, `qualidade` and `aviso`. Cite the source in anything you publish.

Never commit your key; export it: `export DATAX_API_KEY=...`

## curl

```bash
# Catalog
curl -s -H "Authorization: Bearer $DATAX_API_KEY" "https://www.piranot.com.br/datax/api/v1/catalog"

# IPCA series, 2024
curl -s -H "X-Api-Key: $DATAX_API_KEY" \
  "https://www.piranot.com.br/datax/api/v1/indicadores?id=ipca&de=2024-01&ate=2024-12"

# Monetary correction (a month without a published rate is an error, never 0%)
curl -s -H "Authorization: Bearer $DATAX_API_KEY" \
  "https://www.piranot.com.br/datax/api/v1/correcao?indice=ipca&valor=1000&de=2024-01&ate=2024-12"

# Verify a claim
curl -s -X POST -H "Authorization: Bearer $DATAX_API_KEY" -H "Content-Type: application/json" \
  -d '{"indicador":"ipca","valor":0.52,"periodo":"2024-12"}' \
  "https://www.piranot.com.br/datax/api/v1/verificar"

# Public status (no key)
curl -s "https://www.piranot.com.br/datax/api/v1/status.json"
```

## TypeScript (Node 24, no dependencies)

```ts
const BASE = 'https://www.piranot.com.br/datax/api/v1';
const headers = { Authorization: `Bearer ${process.env.DATAX_API_KEY}` };

async function datax<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`DATAX ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

const ipca = await datax<{ dados: { date: string; value: number }[]; qualidade: { status: string } }>('/indicadores?id=ipca&de=2024-01&ate=2024-12');
console.log(ipca.qualidade.status, ipca.dados.length);
```

Feed the series into the local engine, e.g. `corrigir` from `lib/metodos/correcao`, or use the bundled sample `datasets/samples/series-ipca-2024-ibge.json`.

## Python (stdlib)

```python
import json, os, urllib.request

req = urllib.request.Request(
    "https://www.piranot.com.br/datax/api/v1/indicadores?id=ipca&de=2024-01&ate=2024-12",
    headers={"X-Api-Key": os.environ["DATAX_API_KEY"]},
)
with urllib.request.urlopen(req, timeout=30) as r:
    body = json.load(r)
print(body["qualidade"]["status"], len(body["dados"]))
```

## MCP clients

All clients use the remote streamable-HTTP server and the same key header.

### Claude Desktop (`claude_desktop_config.json`)

Remote servers are best added through *Settings → Connectors*; for config-file setups use the `mcp-remote` bridge:

```json
{
  "mcpServers": {
    "datax": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://www.piranot.com.br/datax/mcp", "--header", "Authorization: Bearer ${DATAX_API_KEY}"],
      "env": { "DATAX_API_KEY": "<your key>" }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "datax": {
      "url": "https://www.piranot.com.br/datax/mcp",
      "headers": { "Authorization": "Bearer ${env:DATAX_API_KEY}" }
    }
  }
}
```

### Gemini CLI (`settings.json`)

```json
{
  "mcpServers": {
    "datax": {
      "httpUrl": "https://www.piranot.com.br/datax/mcp",
      "headers": { "Authorization": "Bearer $DATAX_API_KEY" }
    }
  }
}
```

### Claude Code

```bash
claude mcp add --transport http datax https://www.piranot.com.br/datax/mcp --header "Authorization: Bearer $DATAX_API_KEY"
```

## Tools

`catalogo`, `serie`, `consultar`, `novidades`, `verificar` — read-only, idempotent. Input schemas and call/response examples: [`mcp/tools-schema.json`](../mcp/tools-schema.json).

## Errors and limits

`400` invalid parameters · `401` missing/invalid key · `404` dataset or period unavailable · `429` rate limit (honour `Retry-After`).
When `qualidade.status` is `quarentena`, the response is the last good version; surface that to your readers.
