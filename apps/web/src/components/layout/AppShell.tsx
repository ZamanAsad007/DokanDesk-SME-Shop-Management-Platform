import { useMemo, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Building2,
  ChevronDown,
  Languages,
  LogOut,
  Menu,
  Moon,
  Store,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { useTheme } from '@/features/theme/ThemeContext';
import { setAppLanguage } from '@/i18n';
import { NAV_GROUPS, filterNavGroupsByPermissions } from './nav-config';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function AppShell() {
  const { t, i18n } = useTranslation();
  const { isDark, toggleTheme } = useTheme();
  const {
    user,
    tenant,
    branches,
    activeBranchId,
    setActiveBranchId,
    logout,
    hasAnyPermission,
  } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleGroups = useMemo(
    () => filterNavGroupsByPermissions(NAV_GROUPS, hasAnyPermission, Boolean(user?.isSuperAdmin)),
    [hasAnyPermission, user?.isSuperAdmin],
  );

  const currentLang = i18n.language === 'bn' ? 'bn' : 'en';
  const toggleLanguage = () => {
    void setAppLanguage(currentLang === 'en' ? 'bn' : 'en');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNav = (onSelect?: () => void) => (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      {visibleGroups.map((group) => (
        <div key={group.title}>
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group.titleKey ? t(group.titleKey, group.title) : group.title}
          </p>
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onSelect}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.labelKey ? t(item.labelKey, item.label) : item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r bg-card lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight text-foreground">DokanDesk</p>
            <p className="truncate text-xs text-muted-foreground">{tenant?.name || 'Shop'}</p>
          </div>
        </div>
        {renderNav()}
        <div className="border-t p-4">
          <div className="rounded-md bg-muted/60 px-3 py-2 text-xs">
            <p className="font-medium text-foreground">{tenant?.name}</p>
            <p className="text-muted-foreground">
              @{tenant?.slug} · {tenant?.currency}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 flex-col border-r bg-card">
            <div className="flex h-16 items-center justify-between border-b px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Store className="h-4 w-4" />
                </div>
                <span className="font-bold">DokanDesk</span>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)}>
                <X className="h-5 w-5" />
              </Button>
            </div>
            {renderNav(() => setMobileOpen(false))}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            {branches.length > 0 ? (
              <div className="flex items-center gap-2">
                <Building2 className="hidden h-4 w-4 text-muted-foreground sm:block" />
                <Select
                  value={activeBranchId ?? undefined}
                  onValueChange={(val) => setActiveBranchId(val)}
                >
                  <SelectTrigger className="h-8 w-[180px] text-xs sm:w-[220px]">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id}>
                        {branch.name} ({branch.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 px-2.5 text-xs"
              onClick={toggleLanguage}
              aria-label="Toggle language"
            >
              <Languages className="h-4 w-4" />
              <span>{currentLang === 'en' ? 'বাংলা' : 'EN'}</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={isDark ? t('common.lightMode', 'Light mode') : t('common.darkMode', 'Dark mode')}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <span className="max-w-[140px] truncate font-medium">{user?.name}</span>
                  <Badge variant="secondary" className="hidden text-[10px] sm:inline-flex">
                    {user?.role}
                  </Badge>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-0.5">
                    <span className="text-sm font-medium text-foreground">{user?.name}</span>
                    <span className="text-xs font-normal text-muted-foreground">{user?.email}</span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive">
                  <LogOut className="h-4 w-4" />
                  <span>{t('common.signOut', 'Sign out')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
