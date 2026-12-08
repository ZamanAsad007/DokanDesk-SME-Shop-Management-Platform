import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { Permission } from '@dokandesk/shared';
import { useAuth } from './AuthContext';
import { Skeleton } from '@/components/ui/skeleton';

interface ProtectedRouteProps {
  children: ReactNode;
  anyPermission?: readonly Permission[];
  requireSuperAdmin?: boolean;
}

export function ProtectedRoute({
  children,
  anyPermission,
  requireSuperAdmin,
}: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated, hasAnyPermission } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-8">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (requireSuperAdmin && !user?.isSuperAdmin) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border bg-card p-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">Super-Admin Access Required</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          This area is restricted to platform super-administrators.
        </p>
      </div>
    );
  }

  if (anyPermission && anyPermission.length > 0 && !hasAnyPermission(anyPermission)) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border bg-card p-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">Access Restricted</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Your current role does not have permission to view this section. Contact your shop owner
          if you need access.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
