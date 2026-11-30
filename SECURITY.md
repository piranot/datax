# Security Policy / Política de Segurança

## Reporting a vulnerability / Como reportar

**EN** — Please do not open public issues for security problems. Use GitHub's private
"Report a vulnerability" (Security Advisories) on this repository, or contact PIRANOT through
the channels listed at <https://www.piranot.com.br/datax/>. We acknowledge reports within 5 business days.

**PT-BR** — Não abra issues públicas para falhas de segurança. Use o "Report a vulnerability"
(Security Advisories) privado deste repositório ou os canais em <https://www.piranot.com.br/datax/>.
Confirmamos o recebimento em até 5 dias úteis.

## Scope / Escopo

- Código deste repositório (`lib/`, `scripts/`, `colab/`), integridade dos contratos `datax-colab-v1`
  (hash SHA-256 canônico, assinatura HMAC, confinamento de caminhos, quarentena).
- Fora de escopo: infraestrutura de produção do PIRANOT e fontes oficiais de terceiros.

## Hygiene / Higiene

Este repositório nunca deve conter credenciais, caminhos ou endereços internos. `npm run audit:secrets`
verifica isso e roda nos testes. Se encontrar um vazamento, reporte pelo canal privado acima.
