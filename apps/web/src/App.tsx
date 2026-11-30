import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { Permission } from '@dokandesk/shared';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { AppShell } from '@/components/layout/AppShell';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProductsPage } from '@/pages/catalog/ProductsPage';
import { CatalogMetaPage } from '@/pages/catalog/CatalogMetaPage';
import { CsvImportPage } from '@/pages/catalog/CsvImportPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RoutePlaceholder({ title }: { title: string }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Loading module...</p>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />

      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<DashboardPage />} />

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
          path="/inventory/levels"
          element={
            <ProtectedRoute anyPermission={[Permission.INVENTORY_VIEW]}>
              <RoutePlaceholder title="Stock Levels" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/inventory/movements"
          element={
            <ProtectedRoute anyPermission={[Permission.INVENTORY_VIEW]}>
              <RoutePlaceholder title="Stock Movements" />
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
              <RoutePlaceholder title="Adjustments & Transfers" />
            </ProtectedRoute>
          }
        />

        <Route
          path="/settings/shop"
          element={
            <ProtectedRoute anyPermission={[Permission.SETTINGS_VIEW, Permission.SETTINGS_MANAGE]}>
              <RoutePlaceholder title="Shop Profile" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/users"
          element={
            <ProtectedRoute anyPermission={[Permission.USERS_VIEW, Permission.USERS_MANAGE]}>
              <RoutePlaceholder title="Staff & Roles" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/branches"
          element={
            <ProtectedRoute anyPermission={[Permission.BRANCHES_VIEW, Permission.BRANCHES_MANAGE]}>
              <RoutePlaceholder title="Branches" />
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
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
        <Toaster position="top-right" richColors closeButton />
      </AuthProvider>
    </QueryClientProvider>
  );
}
