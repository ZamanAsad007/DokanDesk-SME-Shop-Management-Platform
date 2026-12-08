# DokanDesk — Multi-Tenant SME Shop Management Platform

> **POS · Inventory Ledger · Customer Dues (Baki) · Purchasing · Accounts · Reports · Super-Admin**

DokanDesk is a full-stack, multi-tenant SaaS platform designed for small and medium retail shops. A single platform serves multiple independent shops (**tenants**), each with multiple **branches**, **role-based staff**, **catalog & pricing**, **append-only inventory & financial ledgers**, a **keyboard-first POS terminal**, **customer credit (baki) tracking**, **supplier payables**, **expenses & money accounts**, **background report exports**, **scheduled jobs & reconciliation**, **Bangla/English i18n**, **dark mode**, and a **super-admin console** with subscription plans and feature flags.

> **Disclaimer:** DokanDesk is a portfolio/engineering project using **fake/synthetic data only**. Payment methods (Card, bKash, Nagad) and SMS notifications use mock provider interfaces. VAT/tax percentages are configurable defaults and do not constitute legal or accounting advice.

---

## Table of Contents

- [Core Features](#core-features)
- [Architecture](#architecture)
- [Monorepo Structure](#monorepo-structure)
- [Engineering Invariants](#engineering-invariants)
- [Roles & Permissions Matrix](#roles--permissions-matrix)
- [Tech Stack](#tech-stack)
- [Local Development Setup](#local-development-setup)
- [Available Scripts](#available-scripts)
- [Testing & Verification](#testing--verification)
- [Environment Variables](#environment-variables)
- [Security & Secret Hygiene](#security--secret-hygiene)
- [Implementation Roadmap](#implementation-roadmap)

---

## Core Features

### 1. Multi-Tenancy, Auth & RBAC
- **Shop Self-Registration (`POST /api/v1/auth/register`)**: Atomically provisions a tenant shop, its main branch (`MAIN`), an `OWNER` account, and default subscription plan.
- **Authentication & Token Lifecycle**: JWT access tokens (15m) + rotating SHA-256 hashed refresh tokens (7d), login rate throttling, and password reset tokens.
- **Role-Based Access Control (RBAC)**: Five built-in roles (`OWNER`, `MANAGER`, `CASHIER`, `ACCOUNTANT`, `STOREKEEPER`) with fine-grained permission guards across every endpoint and UI route.
- **Branch-Scoped Staff Access**: Staff members are assigned to specific branches, enforced by `BranchAccessGuard`.

### 2. Product Catalog & Pricing
- **Catalog Hierarchy**: Nested categories, brands, and units (`pcs`, `kg`, etc.) with unit conversions.
- **Products & Variants**: SKU, barcode, integer-paisa `cost_price`, `selling_price`, `mrp`, per-product VAT %, reorder levels, product image uploads, and immutable `PriceHistory` audit records.
- **CSV Import / Export**: Bulk product CSV import with per-row validation reporting and CSV catalog export.

### 3. Append-Only Inventory Ledger
- **Immutable Stock Movements**: Every stock change (`OPENING`, `PURCHASE`, `SALE`, `SALE_RETURN`, `PURCHASE_RETURN`, `ADJUSTMENT`, `DAMAGE`, `TRANSFER_IN`, `TRANSFER_OUT`) appends a row to `stock_movements`.
- **Cached Branch Stock Levels**: `stock_levels` is updated atomically inside the same database transaction with `FOR UPDATE` row locking and optional negative-stock enforcement.
- **Operations**: Opening stock, reasoned stock adjustments, damage write-offs, and multi-branch stock transfers (`DISPATCHED` → `RECEIVED`).

### 4. Suppliers & Purchasing
- **Supplier Directory & Payables Ledger**: Append-only `supplier_ledger` tracking purchase invoices, payments, and purchase returns.
- **Weighted Average Cost (WAC)**: Receiving purchase invoices recalculates product cost price atomically.
- **Concurrency-Safe Payments**: Row-locked supplier payment processing and payables reporting.

### 5. POS Terminal & Shift Management
- **Keyboard-First POS (`/pos`)**: Auto-focused barcode/SKU scanner (`F2`), keyboard shortcuts help (`F1`), held/parked carts (`F6`), line & order discounts (% or fixed paisa), and live cart calculation.
- **Manager PIN Override**: Cashiers exceeding `cashierMaxDiscountPercent`, voiding sales, or performing restricted overrides authenticate with a Manager PIN.
- **Split & Credit Payments**: Combine Cash, Card (mock), bKash/Nagad (mock), and Customer Due (Baki) in a single checkout with customer credit-limit validation.
- **Gap-Free Branch Invoice Numbering**: Atomic per-branch `InvoiceCounter` sequence generation.
- **Receipts & Returns**: Printable 80mm thermal receipt HTML, downloadable A4 invoice PDF (`pdfkit`), partial/full sale returns, and full sale voids.
- **Cashier Shifts**: Open shift with cash float, record paid-in/paid-out movements, close shift with variance preview, and generate Z-reports.

### 6. Customers & Due (Baki) Ledger
- **Append-Only Due Ledger (`customer_ledger`)**: Records `SALE_DUE`, `PAYMENT`, `RETURN`, and `ADJUSTMENT` entries.
- **Due Collection & Credit Limits**: Collect payments with receipt numbers, enforce credit limits on POS credit sales, view 0–30 / 31–60 / 60+ day due aging, and generate customer PDF statements.

### 7. Expenses & Money Accounts
- **Money Accounts**: Cash, Bank, and Mobile Money (bKash) accounts with append-only `account_transactions` protected by PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers.
- **Inter-Account Transfers**: Atomic debit + credit transfers between accounts.
- **Expenses**: Categorized shop expenses with file attachments and voiding via compensating ledger entries.
- **Financial Views**: Cash Book, Day Book, Simple P&L (Revenue − COGS − Expenses), and Receivables vs. Payables summary.

### 8. Reports Hub & Background Exports
- **Live Analytics**: Owner/Manager Dashboard with today's KPIs, 7/30-day revenue & profit trend charts, top products, and low-stock watchlist.
- **Core Reports**: Sales by day/product/category/cashier/branch, profit by product, stock valuation, dead stock, low stock, VAT summary, customer due aging, supplier payables, and shift variance reports.
- **BullMQ Async Exports**: Enqueue CSV and PDF report exports in Redis-backed BullMQ queues (`report-exports`) and download finished files.

### 9. Scheduled Jobs, Notifications & Reconciliation
- **Automated Background Jobs (BullMQ)**:
  - **Daily Summary Email**: Aggregates daily sales, POS collections, due collections, and expenses, emailed to active shop owners via `EmailProvider` (`nodemailer` SMTP / Mailpit locally).
  - **Low-Stock Digest**: Emails owners and managers with active items at or below reorder threshold.
  - **Due Reminders**: Dispatches customer due reminders via `SmsProvider` (`MockSmsProvider`), masking phone numbers in logs.
  - **Ledger Reconciliation**: Verifies `stock_levels` vs. `SUM(stock_movements)`, `customers.current_due_paisa` vs. `SUM(customer_ledger)`, `suppliers.current_balance_paisa` vs. `SUM(supplier_ledger)`, and `money_accounts.current_balance_paisa` vs. `SUM(account_transactions)`, recording each run in `reconciliation_runs`.

### 10. Platform Admin, Audit, Backup, i18n & Dark Mode
- **Audit Log Viewer (`/settings/audit-logs`)**: Filterable audit trail with side-by-side `oldValues` vs. `newValues` JSON inspection.
- **Tenant Data Backup (`.zip`)**: Generates a full shop JSON backup archive via `JSZip` (excluding password hashes, PIN hashes, and auth tokens).
- **Super-Admin Console (`/super-admin`)**: Cross-tenant overview KPIs, tenant directory with usage meters, plan assignment, tenant suspension/reactivation (immediately enforced on JWT requests), plan & feature flag editor (`FREE`, `STARTER`, `PRO`, `ENTERPRISE`), and platform-wide job triggers.
- **Plan Limits & Feature Flags**: Enforces `maxBranches`, `maxUsers`, `maxProducts`, `backupExport`, `scheduledNotifications`, `dueReminders`, and `multiBranch`.
- **Bangla / English i18n & Dark Mode**: Instant `EN / বাংলা` switching via `react-i18next` and Light/Dark theme switching via Tailwind CSS class tokens.

---

## Architecture

DokanDesk is built as a **Modular Monolith** using NestJS for the backend API, React + Vite for the frontend web app, and a shared TypeScript/Zod workspace package.

```mermaid
flowchart LR
  Web["React + Vite Web App (apps/web)"] -->|REST JSON + JWT| API["NestJS Modular Monolith (apps/api)"]
  Shared["@dokandesk/shared (Zod, Money, RBAC)"] --> Web
  Shared --> API
  API --> PG[("PostgreSQL 16 (Prisma)")]
  API --> Redis[("Redis 7 + BullMQ Workers")]
  API --> SMTP["SMTP / Mailpit (Dev Email)"]
  API --> Storage["Local Uploads (Products, Expenses, Reports)"]
```

### Backend Modules (`apps/api/src`)
| Module | Responsibility |
|---|---|
| `auth` | Shop registration, JWT access/refresh rotation, RBAC & Super-Admin guards, throttling |
| `tenants` / `branches` / `users` | Shop settings, multi-branch setup, staff & Manager PIN management |
| `catalog` | Categories, brands, units/conversions, products, variants, CSV import/export, images |
| `inventory` | Append-only stock movements, branch stock levels, adjustments, damage, transfers |
| `purchasing` | Suppliers, purchase orders/invoices, WAC updates, supplier ledger & payments, returns |
| `customers` | Customer profiles, credit limits, append-only baki ledger, payments, aging, PDF statements |
| `sales` | Transactional POS checkout, idempotency, held carts, returns, voids, shifts, 80mm & PDF invoices |
| `accounts` | Cash/Bank/bKash money accounts, immutable transactions, transfers, expenses, Cash Book & P&L |
| `reports` | Dashboard KPIs, analytical queries, BullMQ CSV/PDF export worker |
| `notifications` | `EmailProvider` (SMTP/Nodemailer), `MockSmsProvider` (masked phone logs), delivery logs |
| `jobs` | BullMQ scheduled/on-demand daily summary, low-stock digest, due reminders, and reconciliation |
| `platform` | Audit log viewer, ZIP backup export, subscription usage, Super-Admin console & plan management |

---

## Monorepo Structure

```text
DokanDesk/
├── apps/
│   ├── api/                 # NestJS 11 API + Prisma 6 + BullMQ workers + Vitest E2E tests
│   │   ├── prisma/          # schema.prisma (multi-tenant PostgreSQL schema)
│   │   ├── src/             # Modular domain services, controllers, guards, common utilities
│   │   └── test/            # E2E & tenant-isolation test suites
│   └── web/                 # React 18 + Vite + Tailwind + shadcn/ui + TanStack Query + Vitest
│       └── src/
│           ├── components/  # AppShell, nav config, POS widgets, charts, shared UI primitives
│           ├── features/    # AuthContext, ThemeContext, POS cart math
│           ├── i18n/        # react-i18next setup + English & Bangla translation dictionaries
│           ├── lib/         # Typed API client & endpoint wrappers
│           └── pages/       # Route screens (Dashboard, POS, Catalog, Inventory, Purchasing, Sales, Accounts, Reports, Platform, Super-Admin)
├── packages/
│   └── shared/              # @dokandesk/shared: integer paisa helpers, RBAC matrix, Zod schemas
├── docs/
│   └── DECISIONS.md         # Architectural Decision Records (ADRs 001–004)
├── scripts/
│   └── generate-secrets.sh  # Generates local .env secrets safely
├── docker-compose.yml       # PostgreSQL 16, Redis 7, Mailpit
├── .env.example             # Safe template with placeholder environment variables
├── AGENTS.md                # Repository safety, Git, secret hygiene, and code quality rules
└── SME_POS_DESIGN.md        # System specification and 15-day implementation plan
```

---

## Engineering Invariants

1. **Strict Tenant Isolation**: Every tenant-owned record carries `tenant_id`. All endpoints derive tenant identity from the verified JWT (`@CurrentTenant()`), reject mismatched `x-tenant-id` headers, and are verified by automated cross-tenant isolation tests (`apps/api/test/tenant-isolation.e2e.spec.ts` and module E2E specs).
2. **Integer Paisa Money Math**: All monetary values are stored as integer paisa (`BigInt` in PostgreSQL, integer numbers in DTOs/UI; `1 BDT = 100 paisa`). Floating-point arithmetic is never used for money; formatting happens only at presentation boundaries (`formatPaisa` in `packages/shared/src/money/money.ts`).
3. **Append-Only Ledgers**: `stock_movements`, `customer_ledger`, `supplier_ledger`, `account_transactions`, and `audit_logs` are strictly append-only. PostgreSQL triggers enforce immutability on ledger tables, and errors/voids are corrected with compensating entries.
4. **Concurrency-Safe Checkout & Gap-Free Invoices**: Checkout locks branch stock rows (`FOR UPDATE`), prevents overselling under concurrent load (tested with 200 parallel checkout requests), enforces `Idempotency-Key` deduplication, and increments branch invoice counters atomically.
5. **Fail-Fast Configuration**: Missing or invalid environment variables fail Zod validation (`apps/api/src/config/env.ts`) on startup—no hardcoded secret fallbacks exist.

---

## Roles & Permissions Matrix

Defined centrally in [`packages/shared/src/permissions/permissions.ts`](packages/shared/src/permissions/permissions.ts):

| Area | Owner | Manager | Cashier | Accountant | Storekeeper |
|---|:---:|:---:|:---:|:---:|:---:|
| Shop Settings & Backup | Manage | View | — | — | — |
| Staff & Branches | Manage | View | — | — | — |
| Catalog & Pricing | Manage | Manage | View | View | Manage (Catalog) |
| Inventory & Transfers | Manage | Manage | — | View | Manage |
| Purchasing & Payables | Manage | Manage + Pay | — | View + Pay | View + Receive |
| POS Checkout & Shifts | Full | Full + Override + Void | Checkout + Return + Shift | — | — |
| Customers & Due Collection | Manage + Collect | Manage + Collect | Manage + Collect | View + Collect | — |
| Expenses & Money Accounts | Manage | Manage | — | Manage | — |
| Reports | All | All | Own Shift | Financial | Stock |
| Audit Logs | View | View | — | View | — |

Platform-wide tenant and plan administration (`/super-admin`) requires `is_super_admin` privileges in addition to authentication.

---

## Tech Stack

- **Backend**: NestJS 11, TypeScript 5.7, Prisma 6, PostgreSQL 16, Redis 7, BullMQ 6, Zod, Argon2, JWT, Pino, PDFKit, Nodemailer, JSZip, Swagger/OpenAPI (`/api/docs`)
- **Frontend**: React 18, Vite 6, TypeScript, Tailwind CSS 3, Radix UI / shadcn-style primitives, TanStack Query v5, TanStack Table, React Hook Form, Zod, `react-i18next`, Lucide Icons, Sonner
- **Testing & Tooling**: Vitest, Supertest, Testing Library, ESLint, Prettier, pnpm Workspaces, Gitleaks

---

## Local Development Setup

### Prerequisites
- Node.js `>= 22`
- `pnpm` (`10.x`)
- Docker & Docker Compose (for PostgreSQL, Redis, and Mailpit)

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Configure Environment & Local Infrastructure
```bash
# Copy env template and generate local development secrets into .env (gitignored)
cp .env.example .env
bash scripts/generate-secrets.sh
```

Copy or symlink `.env` to `apps/api/.env` if running Prisma CLI directly inside `apps/api`:
```bash
cp .env apps/api/.env
```

Start PostgreSQL, Redis, and Mailpit:
```bash
pnpm infra:up
```

### 3. Build Shared Package & Sync Database Schema
```bash
pnpm --filter @dokandesk/shared build
pnpm --filter @dokandesk/api exec prisma generate
pnpm --filter @dokandesk/api exec prisma db push
```

### 4. Start Development Servers
Run API (port `3000`) and Web (port `5173`) in separate terminals:
```bash
# Terminal 1: NestJS API + BullMQ workers
pnpm --filter @dokandesk/api start:dev

# Terminal 2: React + Vite frontend
pnpm --filter @dokandesk/web dev
```

Useful local URLs:
- **Web App**: `http://localhost:5173`
- **API Base**: `http://localhost:3000/api/v1`
- **Swagger Docs**: `http://localhost:3000/api/docs`
- **Health / Readiness**: `http://localhost:3000/health`, `http://localhost:3000/ready`
- **Mailpit Web UI** (captures dev emails): `http://localhost:8025`

---

## Available Scripts

From the repository root:

| Command | Description |
|---|---|
| `pnpm lint` | Run ESLint across `packages/shared`, `apps/api`, and `apps/web` |
| `pnpm typecheck` | Run TypeScript typechecking across all workspaces |
| `pnpm test` | Run all Vitest unit, integration, and E2E suites across all workspaces |
| `pnpm build` | Build `@dokandesk/shared`, `@dokandesk/api`, and `@dokandesk/web` |
| `pnpm format` / `pnpm format:check` | Format or verify formatting with Prettier |
| `pnpm infra:up` / `pnpm infra:down` | Start or stop Docker Compose Postgres, Redis, and Mailpit |

---

## Testing & Verification

Run the full validation suite across all packages:
```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Test suites include:
- **`packages/shared`**: Money math (`money.spec.ts`), RBAC permission checks, schema validation, inventory/sales/accounts/reports/platform helpers.
- **`apps/api`**: Unit specs + 10+ end-to-end Supertest suites against PostgreSQL & Redis covering auth, cross-tenant isolation, catalog, inventory concurrency, purchasing, customer ledgers, 200-way parallel POS checkout, accounts, BullMQ report exports, scheduled jobs, reconciliation, backup ZIP, plan limits, and super-admin controls.
- **`apps/web`**: Vitest + Testing Library component/page specs covering login, navigation permissions, POS barcode/checkout/PIN flows, dashboard KPIs, reports hub, accounts/expenses, audit viewer, jobs/reconciliation, super-admin console, dark mode, and Bangla/English i18n.

---

## Environment Variables

See [`.env.example`](.env.example) for the complete template. Key variable names (never commit real values):

| Variable | Purpose |
|---|---|
| `NODE_ENV`, `PORT`, `WEB_ORIGIN`, `LOG_LEVEL` | Runtime mode, API listen port, allowed CORS origin, Pino log level |
| `DATABASE_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | PostgreSQL connection URL and local Docker credentials |
| `REDIS_URL` | Redis connection URL for BullMQ queues & workers |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | JWT signing secrets (min 32 chars) and token TTLs |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP transport configuration (Mailpit locally) |
| `SUPER_ADMIN_EMAILS` | Optional comma-separated list of platform super-admin email addresses |

---

## Security & Secret Hygiene

- Pre-commit hooks (`.githooks/pre-commit`) and GitHub Actions (`.github/workflows/secret-scan.yml`) run **Gitleaks** and block committing `.env*`, private keys, or credentials.
- Backup ZIP exports explicitly exclude `password_hash`, `manager_pin_hash`, `refresh_tokens`, and `password_reset_tokens`.
- SMS notification logs mask customer phone numbers (`+880****78`) and never store raw digits in log output.

---

## Implementation Roadmap

- **Phases 0–7**: Monorepo guardrails, PostgreSQL + Prisma multi-tenancy, Auth/RBAC, Catalog, Append-only Inventory, Purchasing, Customers/Dues, Transactional POS Engine ✅
- **Phases 8–12**: React + Vite Web Foundation, Hero POS Screen, Purchases/Customers/Shifts UI, Expenses/Accounts/Reports API + BullMQ CSV/PDF Exports, Dashboard & Reports Hub UI ✅
- **Phase 13**: Scheduled Jobs (Daily Summary, Low-Stock Digest, Mock SMS Due Reminders, Ledger Reconciliation), Audit Log Viewer, Tenant Backup ZIP, Super-Admin Console, Plan Limits & Feature Flags, Bangla/English i18n, Dark Mode ✅
- **Phases 14–15**: Playwright E2E suite, security hardening pass, demo seed script, production Dockerfiles & deployment (Planned)
