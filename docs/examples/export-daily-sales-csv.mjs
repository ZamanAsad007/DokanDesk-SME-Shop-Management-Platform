#!/usr/bin/env node
/**
 * Example: Export daily sales from DokanDesk Public API v1 (/public/v1/sales)
 * into a spreadsheet-ready CSV file (Excel / Google Sheets compatible).
 *
 * Usage:
 *   DOKANDESK_BASE_URL=http://localhost:3000 \
 *   DOKANDESK_API_KEY=replace-me \
 *   node docs/examples/export-daily-sales-csv.mjs [YYYY-MM-DD] [output.csv]
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const baseUrl = (process.env.DOKANDESK_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const apiKey = process.env.DOKANDESK_API_KEY;
if (!apiKey) {
  console.error('Error: DOKANDESK_API_KEY environment variable is required.');
  process.exit(1);
}

const targetDate = process.argv[2] || new Date().toISOString().slice(0, 10);
const outFile = process.argv[3] || `daily-sales-${targetDate}.csv`;

const startIso = new Date(`${targetDate}T00:00:00.000Z`).toISOString();
const endIso = new Date(`${targetDate}T23:59:59.999Z`).toISOString();

function formatAmountFromPaisa(paisa) {
  return (Number(paisa || 0) / 100).toFixed(2);
}

function escapeCsvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  // Protect spreadsheet users against CSV formula injection
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function fetchAllSalesForDay() {
  const allSales = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const url = new URL(`${baseUrl}/public/v1/sales`);
    url.searchParams.set('startDate', startIso);
    url.searchParams.set('endDate', endIso);
    url.searchParams.set('page', String(page));
    url.searchParams.set('limit', '100');

    const res = await fetch(url, {
      headers: {
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Public API request failed (${res.status}): ${errBody}`);
    }

    const payload = await res.json();
    const rows = Array.isArray(payload.data) ? payload.data : [];
    allSales.push(...rows);

    hasMore = Boolean(payload.meta?.hasMore);
    page += 1;
  }

  return allSales;
}

async function main() {
  const sales = await fetchAllSalesForDay();
  const headers = [
    'Invoice Number',
    'Branch',
    'Status',
    'Subtotal',
    'Discount',
    'VAT',
    'Total',
    'Paid',
    'Due',
    'Item Count',
    'Created At',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const sale of sales) {
    lines.push(
      [
        sale.invoiceNumber,
        sale.branchName,
        sale.status,
        formatAmountFromPaisa(sale.subtotalPaisa),
        formatAmountFromPaisa(sale.discountPaisa),
        formatAmountFromPaisa(sale.vatPaisa),
        formatAmountFromPaisa(sale.totalPaisa),
        formatAmountFromPaisa(sale.paidPaisa),
        formatAmountFromPaisa(sale.duePaisa),
        Array.isArray(sale.items) ? sale.items.length : 0,
        sale.createdAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  const resolvedPath = path.resolve(process.cwd(), outFile);
  await fs.writeFile(resolvedPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`Exported ${sales.length} sale(s) for ${targetDate} to ${resolvedPath}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
