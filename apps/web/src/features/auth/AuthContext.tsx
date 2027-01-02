import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Permission } from '@dokandesk/shared';
import { authApi } from '@/lib/endpoints';
import { getStoredTokens, onAuthFailure, setStoredTokens } from '@/lib/api-client';
import type { AuthResponse, AuthUser, BranchSummary, TenantSummary } from '@/lib/types';

const BRANCH_STORAGE_KEY = 'dokandesk_active_branch_id';

interface AuthContextValue {
  user: AuthUser | null;
  tenant: TenantSummary | null;
  branches: BranchSummary[];
  activeBranchId: string | null;
  setActiveBranchId: (branchId: string) => void;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (input: {
    email: string;
    password: string;
    tenantSlug?: string;
  }) => Promise<{ requiresTwoFactor: true; challengeToken: string; email: string } | { requiresTwoFactor: false }>;
  verifyTwoFactorLogin: (input: { challengeToken: string; code: string }) => Promise<void>;
  demoLogin: (role: 'OWNER' | 'MANAGER' | 'CASHIER') => Promise<void>;
  registerShop: (input: {
    shopName: string;
    shopSlug: string;
    currency: string;
    vatRatePercent: number;
    allowNegativeStock: boolean;
    ownerName: string;
    ownerEmail: string;
    ownerPhone?: string;
    ownerPassword: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (permission: Permission) => boolean;
  hasAnyPermission: (permissions: readonly Permission[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function resolveInitialBranchId(branches: BranchSummary[]): string | null {
  if (branches.length === 0) return null;
  const saved = localStorage.getItem(BRANCH_STORAGE_KEY);
  if (saved && branches.some((b) => b.id === saved)) {
    return saved;
  }
  const main = branches.find((b) => b.isMain);
  return (main ?? branches[0]).id;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<TenantSummary | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [activeBranchId, setActiveBranchIdState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredTokens()));

  const clearSession = useCallback(() => {
    setStoredTokens(null);
    localStorage.removeItem(BRANCH_STORAGE_KEY);
    setUser(null);
    setTenant(null);
    setBranches([]);
    setActiveBranchIdState(null);
    queryClient.clear();
  }, [queryClient]);

  const setActiveBranchId = useCallback((branchId: string) => {
    localStorage.setItem(BRANCH_STORAGE_KEY, branchId);
    setActiveBranchIdState(branchId);
  }, []);

  const refreshProfile = useCallback(async () => {
    const tokens = getStoredTokens();
    if (!tokens) {
      clearSession();
      setIsLoading(false);
      return;
    }

    try {
      const me = await authApi.getMe();
      setUser({
        id: me.id,
        email: me.email,
        name: me.name,
        phone: me.phone,
        role: me.role,
        status: me.status,
        isSuperAdmin: me.isSuperAdmin,
        totpEnabled: me.totpEnabled,
        totpEligible: me.totpEligible,
        permissions: me.permissions,
        branches: me.branches,
      });
      setTenant(me.tenant);
      setBranches(me.branches);
      setActiveBranchIdState(resolveInitialBranchId(me.branches));
    } catch {
      clearSession();
    } finally {
      setIsLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    void refreshProfile();
    const unsubscribe = onAuthFailure(() => {
      clearSession();
    });
    return unsubscribe;
  }, [refreshProfile, clearSession]);

  const applyAuthSession = useCallback(
    async (res: AuthResponse) => {
      setStoredTokens(res.tokens);
      const userBranches = res.user.branches ?? [];
      setUser(res.user);
      setTenant(res.tenant);
      setBranches(userBranches);
      const chosenBranch = resolveInitialBranchId(userBranches);
      setActiveBranchIdState(chosenBranch);
      if (chosenBranch) {
        localStorage.setItem(BRANCH_STORAGE_KEY, chosenBranch);
      }
      await refreshProfile();
    },
    [refreshProfile],
  );

  const login = useCallback(
    async (input: { email: string; password: string; tenantSlug?: string }) => {
      const res = await authApi.login(input);
      if ('requiresTwoFactor' in res && res.requiresTwoFactor) {
        return {
          requiresTwoFactor: true as const,
          challengeToken: res.challengeToken,
          email: res.user.email,
        };
      }
      await applyAuthSession(res as Awaited<ReturnType<typeof authApi.demoLogin>>);
      return { requiresTwoFactor: false as const };
    },
    [applyAuthSession],
  );

  const verifyTwoFactorLogin = useCallback(
    async (input: { challengeToken: string; code: string }) => {
      const res = await authApi.verifyTwoFactorLogin(input);
      await applyAuthSession(res);
    },
    [applyAuthSession],
  );

  const demoLogin = useCallback(
    async (role: 'OWNER' | 'MANAGER' | 'CASHIER') => {
      const res = await authApi.demoLogin(role);
      await applyAuthSession(res);
    },
    [applyAuthSession],
  );

  const registerShop = useCallback(
    async (input: {
      shopName: string;
      shopSlug: string;
      currency: string;
      vatRatePercent: number;
      allowNegativeStock: boolean;
      ownerName: string;
      ownerEmail: string;
      ownerPhone?: string;
      ownerPassword: string;
    }) => {
      const res = await authApi.registerShop(input);
      setStoredTokens(res.tokens);
      const userBranches = res.branch ? [res.branch] : [];
      setUser(res.user);
      setTenant(res.tenant);
      setBranches(userBranches);
      const chosenBranch = resolveInitialBranchId(userBranches);
      setActiveBranchIdState(chosenBranch);
      if (chosenBranch) {
        localStorage.setItem(BRANCH_STORAGE_KEY, chosenBranch);
      }
    },
    [],
  );

  const logout = useCallback(async () => {
    const tokens = getStoredTokens();
    try {
      await authApi.logout(tokens?.refreshToken);
    } catch {
      // Clear local session regardless of network failure
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const hasPermission = useCallback(
    (permission: Permission) => Boolean(user?.permissions.includes(permission)),
    [user],
  );

  const hasAnyPermission = useCallback(
    (permissions: readonly Permission[]) =>
      permissions.length === 0 || permissions.some((p) => Boolean(user?.permissions.includes(p))),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      tenant,
      branches,
      activeBranchId,
      setActiveBranchId,
      isLoading,
      isAuthenticated: Boolean(user && tenant),
      login,
      verifyTwoFactorLogin,
      demoLogin,
      registerShop,
      logout,
      refreshProfile,
      hasPermission,
      hasAnyPermission,
    }),
    [
      user,
      tenant,
      branches,
      activeBranchId,
      setActiveBranchId,
      isLoading,
      login,
      verifyTwoFactorLogin,
      demoLogin,
      registerShop,
      logout,
      refreshProfile,
      hasPermission,
      hasAnyPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
