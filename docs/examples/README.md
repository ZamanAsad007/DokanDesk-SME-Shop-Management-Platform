# DokanDesk Public API v1 & Webhook Examples

DokanDesk exposes a versioned external API under `/public/v1` and outbound HMAC-signed webhooks for integrating spreadsheets, ERPs, storefronts, and warehouse tools.

## OpenAPI Documentation

- Interactive Swagger UI: `GET /public/v1/docs`
- OpenAPI 3.0 JSON Schema: `GET /public/v1/openapi.json`

## Authentication & Scopes

Generate an API key from **Settings → API Keys & Webhooks** in the DokanDesk web app (Owner role required). Raw keys are shown once and stored hashed (SHA-256).

Pass the key in the `x-api-key` request header:

```bash
curl -sS "http://localhost:3000/public/v1/products?limit=20" \
  -H "x-api-key: ${DOKANDESK_API_KEY:?Set DOKANDESK_API_KEY}"
```

Available scopes:

| Scope | Allowed Endpoints |
|---|---|
| `products:read` | `GET /public/v1/products`, `GET /public/v1/products/:id` |
| `stock:read` | `GET /public/v1/stock` |
| `orders:create` | `POST /public/v1/orders` |
| `orders:read` | `GET /public/v1/orders`, `GET /public/v1/orders/:id` |
| `sales:read` | `GET /public/v1/sales` |

Every response includes per-key rate-limit headers:

- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`
- `Retry-After` (when `429 Too Many Requests` is returned)

## Example 1: Export Daily Sales to Spreadsheet CSV

Uses `GET /public/v1/sales` (`sales:read` scope) to export a day's invoices into a spreadsheet-ready CSV file.

```bash
export DOKANDESK_BASE_URL="http://localhost:3000"
export DOKANDESK_API_KEY="replace-me"
node docs/examples/export-daily-sales-csv.mjs 2026-12-31 ./daily-sales.csv
```

## Example 2: Verify Outbound HMAC-Signed Webhooks

Subscribes to `sale.created`, `stock.low`, and `order.created`. Every request includes:

- `X-DokanDesk-Event`: Event name (`sale.created`, `stock.low`, `order.created`)
- `X-DokanDesk-Event-Id`: Unique event ID
- `X-DokanDesk-Delivery-Id`: Unique delivery log ID
- `X-DokanDesk-Timestamp`: Unix timestamp in seconds
- `X-DokanDesk-Signature`: `t=<timestamp>,v1=<hmac_sha256_hex>` where the signed string is `${timestamp}.${rawBody}`

```bash
export DOKANDESK_WEBHOOK_SECRET="replace-me"
export PORT=4010
node docs/examples/webhook-receiver.mjs
```
