# DokanDesk 3–5 Minute Demo Video Script

This script walks through the core SME shop workflow end-to-end using the seeded **DokanDemo Superstore** (`demo-shop`) tenant.

## Preparation

1. Start the full production stack with one command:
   ```bash
   pnpm demo:up
   ```
2. Open `http://localhost:8080` in your browser.
3. Keep the API readiness endpoint (`http://localhost:8080/ready`) or Swagger (`/api/docs` when running locally) handy if highlighting health checks.

---

## Scene 1: Sign-In & Owner Dashboard (~45 seconds)

- **Action**:
  - On `/login`, click **Owner** in the **Try Demo Shop (DokanDemo Superstore)** card (or sign in as `demo-owner@dokandesk.test`, shop slug `demo-shop`).
  - Switch language between **EN** and **বাংলা**, and toggle **Light / Dark** mode briefly in the top bar.
  - Point out the Dashboard KPI cards (Today's Sales, Net Profit, Receivables / Dues, Cash in Hand), the 7/30-day revenue & profit chart, and the **Low Stock Watchlist**.
- **Narration**:
  > "DokanDesk is a multi-tenant SaaS platform built for small and medium retail shops. Every shop gets isolated data, multi-branch support, integer-paisa accounting, and append-only ledgers. On the owner dashboard, we immediately see today's revenue, net profit, customer dues, cash balances, and low-stock alerts."

---

## Scene 2: POS Checkout with Discount Override & Split + Due (Baki) Payment (~90 seconds)

- **Action**:
  - Navigate to **POS** (`/pos`) or press `F2`.
  - Scan or search two items from the catalog (e.g., `DEMO-RICE-5KG` and `DEMO-OIL-2L`).
  - Show live integer-paisa subtotal, VAT, and total updates.
  - Apply an order discount above the cashier limit (e.g., 15%) if signed in as Cashier, or demonstrate the Manager PIN prompt (`4321` for demo shop).
  - Select a customer from the **Customer** picker (or quick-add a customer).
  - Enter a **split payment**: partial **Cash** + remaining balance on **Due (Baki)**, then complete checkout.
  - Show the generated **80mm Thermal Receipt** modal and click **Download A4 PDF**.
- **Narration**:
  > "The POS terminal is keyboard-first. Checkout runs inside a single PostgreSQL transaction with row-level `FOR UPDATE` stock locking, gap-free branch invoice numbering, and idempotency-key protection. Here we combine a partial cash payment with customer credit (baki) while enforcing the customer's credit limit."

---

## Scene 3: Customer Due (Baki) Collection & Ledger Verification (~45 seconds)

- **Action**:
  - Navigate to **Customers** (`/customers`) and open the customer who just purchased on due.
  - Show the append-only **Customer Ledger** (`SALE_DUE` row automatically recorded).
  - Click **Collect Payment**, record a partial/full payment, and show the updated due balance and payment receipt number.
  - Open **Accounts → Cash Book** (`/accounts/cash-book`) to show the cash inflow reflected automatically.
- **Narration**:
  > "Every due sale and collection appends an immutable row to `customer_ledger`—never edited in place—while updating the customer balance and Cash Book atomically."

---

## Scene 4: Low-Stock Alert & Receiving a Purchase Invoice (~45 seconds)

- **Action**:
  - Navigate to **Inventory → Stock Levels** (`/inventory/levels`) or click an item from the Dashboard Low Stock Watchlist.
  - Navigate to **Purchasing → New Purchase Invoice** (`/purchasing/invoices/new`), pick a supplier, add the low-stock SKU at an updated unit cost, and save.
  - Show the stock level incremented and product **Weighted Average Cost (WAC)** recalculated.
- **Narration**:
  > "When stock drops below reorder level, staff receive a purchase invoice. Receiving stock appends `PURCHASE` movements, updates branch stock levels, posts to `supplier_ledger`, and recalculates Weighted Average Cost automatically."

---

## Scene 5: Reports, Background Export & Ledger Reconciliation (~45 seconds)

- **Action**:
  - Navigate to **Reports Hub** (`/reports`).
  - View **Sales by Day** / **Profit by Product** / **Customer Due Aging**.
  - Trigger an async **CSV** or **PDF** export (processed by BullMQ in Redis) and download the file once completed.
  - Open **Settings → Jobs & Reconciliation** (`/settings/jobs`) and trigger **Reconciliation** to show `stock_levels`, `customer_ledger`, `supplier_ledger`, and `account_transactions` verifying with zero drift.
- **Narration**:
  > "Heavy exports run asynchronously via BullMQ and Redis. Finally, our reconciliation job audits every cached stock and financial balance against its append-only ledger sums to guarantee zero drift."
