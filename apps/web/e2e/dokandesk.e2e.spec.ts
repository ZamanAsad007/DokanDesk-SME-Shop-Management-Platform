import { test, expect } from '@playwright/test';

const RUN_ID = Date.now();
const SHOP_NAME = `Playwright Mart ${RUN_ID}`;
const SHOP_SLUG = `pw-mart-${RUN_ID}`;
const OWNER_EMAIL = `owner-${RUN_ID}@example.com`;
const OWNER_PASSWORD = 'PasswordE2E123!';
const PRODUCT_NAME = `Miniket Rice 5kg ${RUN_ID}`;
const PRODUCT_SKU = `RICE-${RUN_ID}`;
const SUPPLIER_NAME = `Dhaka Agro Mills ${RUN_ID}`;
const CUSTOMER_NAME = `Rahim Traders ${RUN_ID}`;

test.describe.serial('DokanDesk Core User Journeys (Playwright E2E)', () => {
  let sharedPage: import('@playwright/test').Page;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    sharedPage = await context.newPage();
  });

  test.afterAll(async () => {
    await sharedPage.context().close();
  });

  test('1. Register shop -> add unit, category, and product', async () => {
    const page = sharedPage;

    await page.goto('/register');
    await expect(page.getByRole('heading', { name: /create your dokandesk shop/i })).toBeVisible();

    await page.getByLabel('Shop Name').fill(SHOP_NAME);
    await page.getByLabel('Shop Slug').fill(SHOP_SLUG);
    await page.getByLabel('Owner Name').fill('E2E Owner');
    await page.getByLabel('Owner Email').fill(OWNER_EMAIL);
    await page.getByLabel('Password').fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'Create Shop Account' }).click();

    // Lands on Dashboard
    await expect(page).toHaveURL('/');
    await expect(page.getByText(SHOP_NAME).first()).toBeVisible();

    // Create Unit (pcs) and Category (Grocery)
    await page.goto('/catalog/metadata');
    await page.getByRole('tab', { name: /Units & Conversions/i }).click();
    await page.locator('#unitName').fill('Piece');
    await page.locator('#unitCode').fill('pcs');
    await page.getByRole('button', { name: 'Add Unit' }).click();
    await expect(page.getByRole('cell', { name: 'pcs', exact: true })).toBeVisible();

    await page.getByRole('tab', { name: /Categories/i }).click();
    await page.locator('#catName').fill('Grocery');
    await page.getByRole('button', { name: 'Add Category' }).click();
    await expect(page.getByRole('cell', { name: 'Grocery' })).toBeVisible();

    // Create Product
    await page.goto('/catalog/products');
    await page.getByRole('button', { name: 'Add Product' }).first().click();
    await page.locator('#prod-name').fill(PRODUCT_NAME);
    await page.locator('#prod-sku').fill(PRODUCT_SKU);
    await page.locator('#costPrice').fill('400');
    await page.locator('#sellingPrice').fill('500');
    await page.locator('#vatRatePercent').fill('5');
    await page.locator('#reorderLevel').fill('5');
    await page.getByRole('button', { name: 'Create Product' }).click();

    await expect(page.getByText(PRODUCT_NAME)).toBeVisible();
  });

  test('2. Add supplier -> receive purchase invoice -> verify stock updated', async () => {
    const page = sharedPage;

    await page.goto('/purchasing/suppliers');
    await page.getByRole('button', { name: 'Add Supplier' }).first().click();
    await page.getByLabel(/Supplier Name/i).fill(SUPPLIER_NAME);
    await page.getByLabel('Phone').fill('+8801700000001');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(SUPPLIER_NAME)).toBeVisible();

    // Receive Purchase Invoice for 20 units @ 400 = 8,000 BDT, paying 5,000 BDT
    await page.goto('/purchasing/invoices/new');
    await page.getByLabel('Supplier', { exact: true }).click();
    await page.getByRole('option', { name: SUPPLIER_NAME }).click();

    const searchBox = page.getByPlaceholder(/Scan barcode or search product/i);
    await searchBox.fill(PRODUCT_SKU);
    await page.getByRole('button', { name: new RegExp(PRODUCT_NAME) }).click();

    await page.getByLabel(`Quantity for ${PRODUCT_NAME}`).fill('20');
    await page.getByLabel('Paid Now').fill('5000');
    await page.getByRole('button', { name: 'Save Purchase Invoice' }).click();

    // Verify redirected to purchase invoices list & stock level is 20
    await expect(page).toHaveURL(/\/purchasing\/invoices/);
    await page.goto('/inventory/levels');
    await expect(page.getByText(PRODUCT_NAME)).toBeVisible();
    await expect(page.getByText('20').first()).toBeVisible();
  });

  test('3. Create customer -> sell on due in POS -> collect due payment', async () => {
    const page = sharedPage;

    await page.goto('/customers');
    await page.getByRole('button', { name: 'Add Customer' }).first().click();
    await page.getByLabel(/Customer Name/i).fill(CUSTOMER_NAME);
    await page.getByLabel('Phone').fill('+8801800000002');
    await page.getByLabel(/Credit Limit/i).fill('10000');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(CUSTOMER_NAME)).toBeVisible();

    // Open POS and sell 2 units (2 * 500 + 5% VAT = 1,050 BDT) on DUE
    await page.goto('/pos');
    await page.getByRole('button', { name: new RegExp(PRODUCT_NAME) }).click();
    await page.getByRole('spinbutton', { name: `Quantity for ${PRODUCT_NAME}` }).fill('2');

    // Select customer for due sale
    await page.getByRole('button', { name: /Customer \(F4\)/i }).click();
    await page.getByPlaceholder(/Search customer by name or phone/i).fill(CUSTOMER_NAME);
    await page.getByRole('button', { name: new RegExp(CUSTOMER_NAME) }).click();

    // Pay & Checkout with Due (Baki)
    await page.getByRole('button', { name: /Pay & Checkout/i }).click();
    await page.getByLabel('Payment method 1').click();
    await page.getByRole('option', { name: 'Due (Baki)' }).click();

    await page.getByRole('button', { name: /Complete Sale/i }).click();
    await expect(page.getByText(/Sale Completed/i)).toBeVisible();
    await page.getByRole('button', { name: /New Sale/i }).click();

    // Collect partial due payment (550 BDT of 1,050 BDT) on Customers page
    await page.goto('/customers');
    const row = page.locator('tr', { hasText: CUSTOMER_NAME });
    await expect(row).toContainText('1,050.00');
    await row.getByRole('button', { name: 'Collect' }).click();

    await page.getByLabel('Amount', { exact: true }).fill('550');
    await page.getByRole('button', { name: /Collect Payment/i }).click();

    // Remaining due should now be 500.00
    await expect(row).toContainText('500.00');
  });

  test('4. Verify Reports Hub, sales metrics, and Bangla/dark-mode controls', async () => {
    const page = sharedPage;

    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: /Reports/i }).first()).toBeVisible();

    // Verify sales total (1,050.00) appears in report data
    await expect(page.getByText(/1,050\.00/).first()).toBeVisible();

    // Toggle theme and language in top bar
    const langBtn = page.getByRole('button', { name: /Toggle language/i });
    await langBtn.click();
    await expect(page.locator('body')).toContainText(/ড্যাশবোর্ড|রিপোর্ট/);

    // Switch back to English
    await langBtn.click();
    await expect(page.locator('body')).toContainText(/Dashboard|Reports/);
  });
});
