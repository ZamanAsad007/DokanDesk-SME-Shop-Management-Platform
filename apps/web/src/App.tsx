import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { Permission } from '@dokandesk/shared';
import '@/i18n';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ThemeProvider } from '@/features/theme/ThemeContext';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProductsPage } from '@/pages/catalog/ProductsPage';
import { CatalogMetaPage } from '@/pages/catalog/CatalogMetaPage';
import { CsvImportPage } from '@/pages/catalog/CsvImportPage';
import { InventoryLevelsPage } from '@/pages/inventory/InventoryLevelsPage';
import { InventoryMovementsPage } from '@/pages/inventory/InventoryMovementsPage';
import { InventoryOperationsPage } from '@/pages/inventory/InventoryOperationsPage';
import { SerialsPage } from '@/pages/inventory/SerialsPage';
import { ProductionPage } from '@/pages/production/ProductionPage';
import { HrPayrollPage } from '@/pages/hr/HrPayrollPage';
import { ShopSettingsPage } from '@/pages/settings/ShopSettingsPage';
import { UsersSettingsPage } from '@/pages/settings/UsersSettingsPage';
import { BranchesSettingsPage } from '@/pages/settings/BranchesSettingsPage';
import { PosPage } from '@/pages/pos/PosPage';
import { SuppliersPage } from '@/pages/purchasing/SuppliersPage';
import { SupplierDetailPage } from '@/pages/purchasing/SupplierDetailPage';
import { PurchaseInvoicesPage } from '@/pages/purchasing/PurchaseInvoicesPage';
import { NewPurchaseInvoicePage } from '@/pages/purchasing/NewPurchaseInvoicePage';
import { CustomersPage } from '@/pages/customers/CustomersPage';
import { CustomerDetailPage } from '@/pages/customers/CustomerDetailPage';
import { CustomerAgingPage } from '@/pages/customers/CustomerAgingPage';
import { PendingCollectionsPage } from '@/pages/customers/PendingCollectionsPage';
import { SatisfactionReportPage } from '@/pages/customers/SatisfactionReportPage';
import { PublicReceiptPage } from '@/pages/public/PublicReceiptPage';
import { PublicStatementPage } from '@/pages/public/PublicStatementPage';
import { SalesHistoryPage } from '@/pages/sales/SalesHistoryPage';
import { SaleDetailPage } from '@/pages/sales/SaleDetailPage';
import { ShiftsPage } from '@/pages/shifts/ShiftsPage';
import { ReportsHubPage } from '@/pages/reports/ReportsHubPage';
import { InsightsPage } from '@/pages/insights/InsightsPage';
import { ExpensesPage } from '@/pages/accounts/ExpensesPage';
import { AccountsPage } from '@/pages/accounts/AccountsPage';
import { CashBookPage } from '@/pages/accounts/CashBookPage';
import { ChartOfAccountsPage } from '@/pages/accounting/ChartOfAccountsPage';
import { JournalEntriesPage } from '@/pages/accounting/JournalEntriesPage';
import { FinancialStatementsPage } from '@/pages/accounting/FinancialStatementsPage';
import { AccountingPeriodsPage } from '@/pages/accounting/AccountingPeriodsPage';
import { BankReconciliationPage } from '@/pages/accounting/BankReconciliationPage';
import { AuditLogsPage } from '@/pages/platform/AuditLogsPage';
import { JobsAndNotificationsPage } from '@/pages/platform/JobsAndNotificationsPage';
import { ApiKeysAndWebhooksPage } from '@/pages/settings/ApiKeysAndWebhooksPage';
import { SecuritySettingsPage } from '@/pages/settings/SecuritySettingsPage';
import { ApprovalsPage } from '@/pages/approvals/ApprovalsPage';
import { SuperAdminPage } from '@/pages/super-admin/SuperAdminPage';
import { CustomerGroupsPage } from '@/pages/b2b/CustomerGroupsPage';
import { PriceListsPage } from '@/pages/b2b/PriceListsPage';
import { QuotationsPage } from '@/pages/b2b/QuotationsPage';
import { SalesOrdersPage } from '@/pages/b2b/SalesOrdersPage';
import { SalesOrderDetailPage } from '@/pages/b2b/SalesOrderDetailPage';
import { DeliveryChallansPage } from '@/pages/b2b/DeliveryChallansPage';
import { PublicQuotationPage } from '@/pages/b2b/PublicQuotationPage';
import { PromotionsPage } from '@/pages/promotions/PromotionsPage';
import { BundlesPage } from '@/pages/promotions/BundlesPage';
import { WarrantyDeskPage } from '@/pages/warranty/WarrantyDeskPage';
import { PublicCatalogPage } from '@/pages/commerce/PublicCatalogPage';
import { PublicOrderTrackPage } from '@/pages/commerce/PublicOrderTrackPage';
import { OnlineOrdersPage } from '@/pages/commerce/OnlineOrdersPage';
import { ShipmentsPage } from '@/pages/commerce/ShipmentsPage';
import { CodReconciliationPage } from '@/pages/commerce/CodReconciliationPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/quotes/public/:token" element={<PublicQuotationPage />} />
      <Route path="/shop/:slug" element={<PublicCatalogPage />} />
      <Route path="/shop/track/:token" element={<PublicOrderTrackPage />} />
      <Route path="/r/:token" element={<PublicReceiptPage />} />
      <Route path="/receipts/public/:token" element={<PublicReceiptPage />} />
      <Route path="/s/:token" element={<PublicStatementPage />} />
      <Route path="/statements/public/:token" element={<PublicStatementPage />} />

      <Route
        path="/pos"
        element={
          <ProtectedRoute anyPermission={[Permission.SALES_CREATE]}>
            <PosPage />
          </ProtectedRoute>
        }
      />

      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<DashboardPage />} />

        <Route
          path="/reports"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.REPORTS_ALL,
                Permission.REPORTS_FINANCIAL,
                Permission.REPORTS_STOCK,
                Permission.REPORTS_OWN_SHIFT,
              ]}
            >
              <ReportsHubPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/insights"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.INSIGHTS_VIEW,
                Permission.REPORTS_ALL,
                Permission.REPORTS_FINANCIAL,
                Permission.REPORTS_STOCK,
              ]}
            >
              <InsightsPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/accounts"
          element={
            <ProtectedRoute anyPermission={[Permission.ACCOUNTS_VIEW, Permission.ACCOUNTS_MANAGE]}>
              <AccountsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounts/expenses"
          element={
            <ProtectedRoute anyPermission={[Permission.EXPENSES_VIEW, Permission.EXPENSES_MANAGE]}>
              <ExpensesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounts/cash-book"
          element={
            <ProtectedRoute anyPermission={[Permission.ACCOUNTS_VIEW]}>
              <CashBookPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting/chart-of-accounts"
          element={
            <ProtectedRoute
              anyPermission={[Permission.ACCOUNTS_VIEW, Permission.ACCOUNTING_JOURNAL]}
            >
              <ChartOfAccountsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting/journal"
          element={
            <ProtectedRoute
              anyPermission={[Permission.ACCOUNTS_VIEW, Permission.ACCOUNTING_JOURNAL]}
            >
              <JournalEntriesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting/reports"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.ACCOUNTS_VIEW,
                Permission.ACCOUNTING_JOURNAL,
                Permission.REPORTS_FINANCIAL,
                Permission.REPORTS_ALL,
              ]}
            >
              <FinancialStatementsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting/periods"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.ACCOUNTS_VIEW,
                Permission.ACCOUNTING_JOURNAL,
                Permission.ACCOUNTING_CLOSE_PERIOD,
              ]}
            >
              <AccountingPeriodsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accounting/reconciliation"
          element={
            <ProtectedRoute
              anyPermission={[Permission.ACCOUNTS_MANAGE, Permission.ACCOUNTING_JOURNAL]}
            >
              <BankReconciliationPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/sales"
          element={
            <ProtectedRoute anyPermission={[Permission.SALES_VIEW]}>
              <SalesHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/sales/:id"
          element={
            <ProtectedRoute anyPermission={[Permission.SALES_VIEW]}>
              <SaleDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/shifts"
          element={
            <ProtectedRoute anyPermission={[Permission.SALES_SHIFT_MANAGE]}>
              <ShiftsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/warranty"
          element={
            <ProtectedRoute anyPermission={[Permission.WARRANTY_VIEW, Permission.WARRANTY_MANAGE]}>
              <WarrantyDeskPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/commerce/orders"
          element={
            <ProtectedRoute anyPermission={[Permission.COMMERCE_VIEW, Permission.COMMERCE_MANAGE]}>
              <OnlineOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/commerce/shipments"
          element={
            <ProtectedRoute anyPermission={[Permission.COMMERCE_VIEW, Permission.COURIER_MANAGE]}>
              <ShipmentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/commerce/cod"
          element={
            <ProtectedRoute anyPermission={[Permission.COMMERCE_VIEW, Permission.COD_RECONCILE]}>
              <CodReconciliationPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/customers"
          element={
            <ProtectedRoute anyPermission={[Permission.CUSTOMERS_VIEW]}>
              <CustomersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customers/aging"
          element={
            <ProtectedRoute anyPermission={[Permission.CUSTOMERS_VIEW]}>
              <CustomerAgingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customers/pending-collections"
          element={
            <ProtectedRoute anyPermission={[Permission.CUSTOMERS_VIEW, Permission.DUES_COLLECT]}>
              <PendingCollectionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customers/satisfaction"
          element={
            <ProtectedRoute anyPermission={[Permission.CUSTOMERS_VIEW, Permission.REPORTS_ALL]}>
              <SatisfactionReportPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customers/:id"
          element={
            <ProtectedRoute anyPermission={[Permission.CUSTOMERS_VIEW]}>
              <CustomerDetailPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/b2b/customer-groups"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.PRICELISTS_MANAGE,
                Permission.CUSTOMERS_MANAGE,
                Permission.CUSTOMERS_VIEW,
              ]}
            >
              <CustomerGroupsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/b2b/price-lists"
          element={
            <ProtectedRoute anyPermission={[Permission.PRICELISTS_MANAGE, Permission.CATALOG_PRICING_VIEW]}>
              <PriceListsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/b2b/quotations"
          element={
            <ProtectedRoute
              anyPermission={[Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE, Permission.SALES_VIEW]}
            >
              <QuotationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/b2b/orders"
          element={
            <ProtectedRoute anyPermission={[Permission.ORDERS_MANAGE, Permission.SALES_VIEW]}>
              <SalesOrdersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/b2b/orders/:id"
          element={
            <ProtectedRoute anyPermission={[Permission.ORDERS_MANAGE, Permission.SALES_VIEW]}>
              <SalesOrderDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/b2b/challans"
          element={
            <ProtectedRoute anyPermission={[Permission.ORDERS_MANAGE, Permission.SALES_VIEW]}>
              <DeliveryChallansPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/purchasing/suppliers"
          element={
            <ProtectedRoute anyPermission={[Permission.PURCHASING_VIEW]}>
              <SuppliersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/purchasing/suppliers/:id"
          element={
            <ProtectedRoute anyPermission={[Permission.PURCHASING_VIEW]}>
              <SupplierDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/purchasing/invoices"
          element={
            <ProtectedRoute anyPermission={[Permission.PURCHASING_VIEW]}>
              <PurchaseInvoicesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/purchasing/invoices/new"
          element={
            <ProtectedRoute anyPermission={[Permission.PURCHASING_RECEIVE]}>
              <NewPurchaseInvoicePage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/catalog/products"
          element={
            <ProtectedRoute anyPermission={[Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE]}>
              <ProductsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/catalog/metadata"
          element={
            <ProtectedRoute anyPermission={[Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE]}>
              <CatalogMetaPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/catalog/import"
          element={
            <ProtectedRoute anyPermission={[Permission.CATALOG_MANAGE]}>
              <CsvImportPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/promotions"
          element={
            <ProtectedRoute anyPermission={[Permission.PROMOTIONS_MANAGE, Permission.CATALOG_VIEW]}>
              <PromotionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/bundles"
          element={
            <ProtectedRoute anyPermission={[Permission.PROMOTIONS_MANAGE, Permission.CATALOG_VIEW]}>
              <BundlesPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/inventory/levels"
          element={
            <ProtectedRoute anyPermission={[Permission.INVENTORY_VIEW]}>
              <InventoryLevelsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/inventory/movements"
          element={
            <ProtectedRoute anyPermission={[Permission.INVENTORY_VIEW]}>
              <InventoryMovementsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/inventory/operations"
          element={
            <ProtectedRoute
              anyPermission={[
                Permission.INVENTORY_VIEW,
                Permission.INVENTORY_ADJUST,
                Permission.INVENTORY_TRANSFER,
              ]}
            >
              <InventoryOperationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/inventory/serials"
          element={
            <ProtectedRoute anyPermission={[Permission.INVENTORY_VIEW]}>
              <SerialsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/inventory/production"
          element={
            <ProtectedRoute anyPermission={[Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE]}>
              <ProductionPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/hr"
          element={
            <ProtectedRoute
              anyPermission={[Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL]}
            >
              <HrPayrollPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/settings/shop"
          element={
            <ProtectedRoute anyPermission={[Permission.SETTINGS_VIEW, Permission.SETTINGS_MANAGE]}>
              <ShopSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/users"
          element={
            <ProtectedRoute anyPermission={[Permission.USERS_VIEW, Permission.USERS_MANAGE]}>
              <UsersSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/branches"
          element={
            <ProtectedRoute anyPermission={[Permission.BRANCHES_VIEW, Permission.BRANCHES_MANAGE]}>
              <BranchesSettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/audit-logs"
          element={
            <ProtectedRoute anyPermission={[Permission.AUDIT_VIEW]}>
              <AuditLogsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/jobs"
          element={
            <ProtectedRoute anyPermission={[Permission.SETTINGS_VIEW, Permission.REPORTS_ALL]}>
              <JobsAndNotificationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/integrations"
          element={
            <ProtectedRoute anyPermission={[Permission.API_KEYS_MANAGE, Permission.WEBHOOKS_MANAGE]}>
              <ApiKeysAndWebhooksPage />
            </ProtectedRoute>
          }
        />
        <Route path="/settings/security" element={<SecuritySettingsPage />} />
        <Route path="/approvals" element={<ApprovalsPage />} />
        <Route
          path="/super-admin"
          element={
            <ProtectedRoute requireSuperAdmin>
              <SuperAdminPage />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
          <Toaster position="top-right" richColors closeButton />
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
