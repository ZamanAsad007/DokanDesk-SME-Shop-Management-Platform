import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, Role } from '@dokandesk/shared';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { authApi, platformApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { TwoFactorSetupResponse } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function SecuritySettingsPage() {
  const { user, tenant, hasPermission, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const canViewRetention = hasPermission(Permission.SETTINGS_VIEW);
  const canManageRetention = hasPermission(Permission.SETTINGS_MANAGE);
  const isOwner = user?.role === Role.OWNER;

  // 2FA State
  const [setupData, setSetupData] = useState<TwoFactorSetupResponse | null>(null);
  const [verifySetupCode, setVerifySetupCode] = useState('');
  const [shownRecoveryCodes, setShownRecoveryCodes] = useState<string[] | null>(null);
  const [regenCode, setRegenCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');

  // Retention State
  const [auditRetentionDays, setAuditRetentionDays] = useState('365');
  const [notifRetentionDays, setNotifRetentionDays] = useState('90');
  const [sessionRetentionDays, setSessionRetentionDays] = useState('30');
  const [exportingData, setExportingData] = useState(false);

  // Deletion State
  const [deletionReason, setDeletionReason] = useState('');
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [gracePeriodDays, setGracePeriodDays] = useState('14');
  const [deletionTotpCode, setDeletionTotpCode] = useState('');

  const twoFactorQuery = useQuery({
    queryKey: ['auth', '2fa-status'],
    queryFn: () => authApi.getTwoFactorStatus(),
  });

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => authApi.listSessions(),
  });

  const retentionQuery = useQuery({
    queryKey: ['platform', 'retention'],
    queryFn: () => platformApi.getRetentionSettings(),
    enabled: canViewRetention,
  });

  const deletionRequestsQuery = useQuery({
    queryKey: ['platform', 'deletion-requests'],
    queryFn: () => platformApi.listDeletionRequests(),
    enabled: canViewRetention,
  });

  useEffect(() => {
    if (retentionQuery.data) {
      setAuditRetentionDays(String(retentionQuery.data.auditLogRetentionDays));
      setNotifRetentionDays(String(retentionQuery.data.notificationLogRetentionDays));
      setSessionRetentionDays(String(retentionQuery.data.sessionRetentionDays));
    }
  }, [retentionQuery.data]);

  const startSetupMutation = useMutation({
    mutationFn: () => authApi.setupTwoFactor(),
    onSuccess: (data) => {
      setSetupData(data);
      setVerifySetupCode('');
      setShownRecoveryCodes(null);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to start 2FA setup')),
  });

  const verifySetupMutation = useMutation({
    mutationFn: (code: string) => authApi.verifyTwoFactorSetup(code),
    onSuccess: async (data) => {
      setSetupData(null);
      setVerifySetupCode('');
      setShownRecoveryCodes(data.recoveryCodes);
      toast.success('TOTP two-factor authentication enabled');
      await queryClient.invalidateQueries({ queryKey: ['auth', '2fa-status'] });
      await refreshProfile();
    },
    onError: (err) => toast.error(formatApiError(err, 'Invalid TOTP verification code')),
  });

  const regenCodesMutation = useMutation({
    mutationFn: (code: string) => authApi.regenerateRecoveryCodes(code),
    onSuccess: async (data) => {
      setShownRecoveryCodes(data.recoveryCodes);
      setRegenCode('');
      toast.success('New recovery codes generated. Store them safely.');
      await queryClient.invalidateQueries({ queryKey: ['auth', '2fa-status'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to regenerate recovery codes')),
  });

  const disable2faMutation = useMutation({
    mutationFn: (payload: { password: string; code: string }) => authApi.disableTwoFactor(payload),
    onSuccess: async () => {
      setDisablePassword('');
      setDisableCode('');
      setShownRecoveryCodes(null);
      toast.success('Two-factor authentication disabled');
      await queryClient.invalidateQueries({ queryKey: ['auth', '2fa-status'] });
      await refreshProfile();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to disable 2FA')),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => authApi.revokeSession(sessionId),
    onSuccess: async () => {
      toast.success('Session revoked');
      await queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to revoke session')),
  });

  const revokeOthersMutation = useMutation({
    mutationFn: () => authApi.revokeOtherSessions(),
    onSuccess: async (data) => {
      toast.success(`Logged out ${data.revokedCount} other session(s)`);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to revoke other sessions')),
  });

  const updateRetentionMutation = useMutation({
    mutationFn: () =>
      platformApi.updateRetentionSettings({
        auditLogRetentionDays: Number(auditRetentionDays),
        notificationLogRetentionDays: Number(notifRetentionDays),
        sessionRetentionDays: Number(sessionRetentionDays),
      }),
    onSuccess: async () => {
      toast.success('Retention policy updated');
      await queryClient.invalidateQueries({ queryKey: ['platform', 'retention'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update retention settings')),
  });

  const runCleanupMutation = useMutation({
    mutationFn: () => platformApi.runRetentionCleanup(),
    onSuccess: async (data) => {
      const total = Object.values(data.deletedCounts).reduce((a, b) => a + b, 0);
      toast.success(`Retention cleanup complete (${total} expired record(s) purged)`);
      await queryClient.invalidateQueries({ queryKey: ['platform', 'retention'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Retention cleanup failed')),
  });

  const createDeletionMutation = useMutation({
    mutationFn: () =>
      platformApi.createDeletionRequest({
        reason: deletionReason,
        confirmationPhrase,
        gracePeriodDays: Number(gracePeriodDays) || 14,
        totpCode: deletionTotpCode.trim() || undefined,
      }),
    onSuccess: async () => {
      setDeletionReason('');
      setConfirmationPhrase('');
      setDeletionTotpCode('');
      toast.success('Tenant deletion request scheduled');
      await queryClient.invalidateQueries({ queryKey: ['platform', 'deletion-requests'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to schedule deletion')),
  });

  const cancelDeletionMutation = useMutation({
    mutationFn: (id: string) => platformApi.cancelDeletionRequest(id, 'Cancelled by shop owner'),
    onSuccess: async () => {
      toast.success('Deletion request cancelled');
      await queryClient.invalidateQueries({ queryKey: ['platform', 'deletion-requests'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to cancel deletion request')),
  });

  const handleDataExport = async () => {
    setExportingData(true);
    try {
      const { blob, filename } = await platformApi.downloadDataExportZip();
      triggerDownload(blob, filename || `dokandesk-data-export-${tenant?.slug || 'shop'}.zip`);
      toast.success('Data export archive downloaded');
      await queryClient.invalidateQueries({ queryKey: ['platform', 'deletion-requests'] });
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to export tenant data'));
    } finally {
      setExportingData(false);
    }
  };

  const twoFactor = twoFactorQuery.data;
  const sessions = sessionsQuery.data ?? [];
  const expectedPhrase = `DELETE ${tenant?.slug ?? ''}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security, Sessions & Data Governance"
        description="Manage TOTP two-factor authentication, active device sessions, data retention policies, and account export/deletion."
      />

      <Tabs defaultValue="2fa" className="space-y-4">
        <TabsList>
          <TabsTrigger value="2fa">Two-Factor Auth (2FA)</TabsTrigger>
          <TabsTrigger value="sessions">
            Active Sessions ({sessions.filter((s) => s.isActive).length})
          </TabsTrigger>
          {canViewRetention ? <TabsTrigger value="governance">Retention & Export</TabsTrigger> : null}
        </TabsList>

        {/* TAB 1: TOTP 2FA */}
        <TabsContent value="2fa" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <KeyRound className="h-5 w-5" />
                    Authenticator App (TOTP 2FA)
                  </CardTitle>
                  <CardDescription>
                    Available for Owner, Manager, and Accountant accounts. Secrets are encrypted at
                    rest and recovery codes are shown only once.
                  </CardDescription>
                </div>
                {twoFactor ? (
                  <Badge variant={twoFactor.enabled ? 'default' : 'outline'}>
                    {twoFactor.enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {twoFactorQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : !twoFactor?.eligible ? (
                <div className="rounded-md border bg-muted/40 p-4 text-sm text-muted-foreground">
                  TOTP 2FA enrollment is restricted to Owner, Manager, and Accountant roles. Your
                  current role is <span className="font-medium text-foreground">{user?.role}</span>.
                </div>
              ) : !twoFactor.enabled ? (
                setupData ? (
                  <div className="grid gap-6 md:grid-cols-2">
                    <div className="flex flex-col items-center justify-center rounded-lg border bg-white p-4">
                      <img
                        src={`data:image/svg+xml;utf8,${encodeURIComponent(setupData.qrSvg)}`}
                        alt="TOTP QR Code"
                        className="h-44 w-44"
                      />
                      <p className="mt-2 text-xs text-muted-foreground">
                        Scan with Google Authenticator, Authy, or 1Password
                      </p>
                    </div>
                    <div className="space-y-4">
                      <div className="space-y-1">
                        <Label>Manual Setup Secret</Label>
                        <div className="flex gap-2">
                          <Input readOnly value={setupData.secret} className="font-mono text-xs" />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => {
                              void navigator.clipboard.writeText(setupData.secret);
                              toast.success('Secret copied');
                            }}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="verify-totp-code">Enter 6-digit verification code</Label>
                        <div className="flex gap-2">
                          <Input
                            id="verify-totp-code"
                            placeholder="123456"
                            maxLength={6}
                            value={verifySetupCode}
                            onChange={(e) => setVerifySetupCode(e.target.value)}
                          />
                          <Button
                            disabled={verifySetupMutation.isPending || verifySetupCode.trim().length < 6}
                            onClick={() => verifySetupMutation.mutate(verifySetupCode.trim())}
                          >
                            {verifySetupMutation.isPending ? 'Verifying...' : 'Activate 2FA'}
                          </Button>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSetupData(null)}
                      >
                        Cancel setup
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-lg border p-4">
                    <div>
                      <p className="font-medium">Two-factor authentication is not active</p>
                      <p className="text-sm text-muted-foreground">
                        Protect privileged actions and sign-ins with an authenticator app.
                      </p>
                    </div>
                    <Button
                      disabled={startSetupMutation.isPending}
                      onClick={() => startSetupMutation.mutate()}
                    >
                      <ShieldCheck className="mr-2 h-4 w-4" />
                      {startSetupMutation.isPending ? 'Preparing...' : 'Enable 2FA'}
                    </Button>
                  </div>
                )
              ) : (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-emerald-500/5 p-4">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      <div>
                        <p className="font-medium">2FA is protecting your account</p>
                        <p className="text-xs text-muted-foreground">
                          Remaining unused recovery codes:{' '}
                          <span className="font-semibold text-foreground">
                            {twoFactor.remainingRecoveryCodesCount}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-3 rounded-lg border p-4">
                      <h4 className="text-sm font-semibold">Regenerate Recovery Codes</h4>
                      <p className="text-xs text-muted-foreground">
                        Replaces all existing recovery codes. Enter a current 6-digit TOTP code to
                        confirm.
                      </p>
                      <div className="flex gap-2">
                        <Input
                          placeholder="6-digit TOTP code"
                          value={regenCode}
                          onChange={(e) => setRegenCode(e.target.value)}
                        />
                        <Button
                          variant="outline"
                          disabled={regenCodesMutation.isPending || regenCode.trim().length < 6}
                          onClick={() => regenCodesMutation.mutate(regenCode.trim())}
                        >
                          <RefreshCw className="mr-1.5 h-4 w-4" />
                          Regenerate
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-lg border border-destructive/30 p-4">
                      <h4 className="text-sm font-semibold text-destructive">Disable 2FA</h4>
                      <div className="space-y-2">
                        <Input
                          type="password"
                          placeholder="Current password"
                          value={disablePassword}
                          onChange={(e) => setDisablePassword(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Input
                            placeholder="TOTP or recovery code"
                            value={disableCode}
                            onChange={(e) => setDisableCode(e.target.value)}
                          />
                          <Button
                            variant="destructive"
                            disabled={
                              disable2faMutation.isPending || !disablePassword || !disableCode.trim()
                            }
                            onClick={() =>
                              disable2faMutation.mutate({
                                password: disablePassword,
                                code: disableCode.trim(),
                              })
                            }
                          >
                            Disable
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {shownRecoveryCodes ? (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4" />
                      <span className="text-sm font-semibold">
                        One-Time Recovery Codes (shown once — save them now!)
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(shownRecoveryCodes.join('\n'));
                        toast.success('Recovery codes copied to clipboard');
                      }}
                    >
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                      Copy All
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {shownRecoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="rounded border bg-background px-2.5 py-1.5 text-center font-mono text-xs font-semibold"
                      >
                        {code}
                      </code>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: ACTIVE SESSIONS */}
        <TabsContent value="sessions" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Laptop className="h-5 w-5" />
                  Active Sessions & Devices
                </CardTitle>
                <CardDescription>
                  Review signed-in devices, remotely terminate suspicious sessions, and protect
                  against refresh token reuse.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={revokeOthersMutation.isPending}
                onClick={() => revokeOthersMutation.mutate()}
              >
                <LogOut className="mr-1.5 h-4 w-4" />
                Log Out Other Devices
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {sessionsQuery.isLoading ? (
                <div className="p-6 space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Device</TableHead>
                      <TableHead>IP Address</TableHead>
                      <TableHead>Last Active</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sessions.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{s.deviceName}</span>
                            {s.isCurrent ? <Badge variant="secondary">Current</Badge> : null}
                          </div>
                          {s.userAgent ? (
                            <p className="max-w-md truncate text-xs text-muted-foreground">
                              {s.userAgent}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{s.ipAddress || '—'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(s.lastActiveAt).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          {s.isActive ? (
                            <Badge variant="default">Active</Badge>
                          ) : (
                            <Badge variant="outline">
                              {s.revokedReason || 'Revoked'}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {s.isActive && !s.isCurrent ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={revokeSessionMutation.isPending}
                              onClick={() => revokeSessionMutation.mutate(s.id)}
                            >
                              <LogOut className="mr-1 h-3.5 w-3.5" />
                              Revoke
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: RETENTION, EXPORT & DELETION */}
        {canViewRetention ? (
          <TabsContent value="governance" className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Data Retention Policy</CardTitle>
                  <CardDescription>
                    Configure retention windows for ephemeral sessions and notification logs. Audit,
                    stock, and accounting ledgers remain append-only.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="ret-audit">Audit Window (days)</Label>
                      <Input
                        id="ret-audit"
                        type="number"
                        min={30}
                        max={3650}
                        disabled={!canManageRetention}
                        value={auditRetentionDays}
                        onChange={(e) => setAuditRetentionDays(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ret-notif">Notifications (days)</Label>
                      <Input
                        id="ret-notif"
                        type="number"
                        min={7}
                        max={3650}
                        disabled={!canManageRetention}
                        value={notifRetentionDays}
                        onChange={(e) => setNotifRetentionDays(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ret-session">Sessions (days)</Label>
                      <Input
                        id="ret-session"
                        type="number"
                        min={7}
                        max={365}
                        disabled={!canManageRetention}
                        value={sessionRetentionDays}
                        onChange={(e) => setSessionRetentionDays(e.target.value)}
                      />
                    </div>
                  </div>
                  {retentionQuery.data ? (
                    <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
                      <p>
                        Total audit events: <strong>{retentionQuery.data.stats.totalAuditLogs}</strong>{' '}
                        · Purgable expired notifications:{' '}
                        <strong>{retentionQuery.data.stats.purgableNotificationLogs}</strong> ·
                        Purgable expired sessions:{' '}
                        <strong>{retentionQuery.data.stats.purgableSessions}</strong>
                      </p>
                      <p>
                        Last cleanup:{' '}
                        {retentionQuery.data.lastRetentionCleanupAt
                          ? new Date(retentionQuery.data.lastRetentionCleanupAt).toLocaleString()
                          : 'Never'}
                      </p>
                    </div>
                  ) : null}
                  {canManageRetention ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={updateRetentionMutation.isPending}
                        onClick={() => updateRetentionMutation.mutate()}
                      >
                        Save Retention Policy
                      </Button>
                      <Button
                        variant="outline"
                        disabled={runCleanupMutation.isPending}
                        onClick={() => runCleanupMutation.mutate()}
                      >
                        Run Cleanup Now
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Tenant Data Portability Export</CardTitle>
                  <CardDescription>
                    Download a complete JSON+ZIP archive of your shop’s catalog, sales, accounting,
                    approvals, and audit records.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Button
                    variant="outline"
                    disabled={!canManageRetention || exportingData}
                    onClick={() => void handleDataExport()}
                  >
                    <Download className="mr-2 h-4 w-4" />
                    {exportingData ? 'Preparing Archive...' : 'Download Full Data Export (.zip)'}
                  </Button>
                </CardContent>
              </Card>
            </div>

            {isOwner ? (
              <Card className="border-destructive/40">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-destructive">
                    <ShieldAlert className="h-5 w-5" />
                    Shop Deletion Request Flow
                  </CardTitle>
                  <CardDescription>
                    Schedule full shop closure with a grace period. You can cancel anytime before
                    execution.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="del-reason">Reason</Label>
                      <Input
                        id="del-reason"
                        placeholder="Why are you closing this shop?"
                        value={deletionReason}
                        onChange={(e) => setDeletionReason(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="del-grace">Grace Period (days)</Label>
                      <Input
                        id="del-grace"
                        type="number"
                        min={1}
                        max={90}
                        value={gracePeriodDays}
                        onChange={(e) => setGracePeriodDays(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="del-phrase">
                        Type <code className="font-mono">{expectedPhrase}</code> to confirm
                      </Label>
                      <Input
                        id="del-phrase"
                        placeholder={expectedPhrase}
                        value={confirmationPhrase}
                        onChange={(e) => setConfirmationPhrase(e.target.value)}
                      />
                    </div>
                    {twoFactor?.enabled ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="del-totp">2FA Verification Code</Label>
                        <Input
                          id="del-totp"
                          placeholder="6-digit TOTP code"
                          value={deletionTotpCode}
                          onChange={(e) => setDeletionTotpCode(e.target.value)}
                        />
                      </div>
                    ) : null}
                  </div>
                  <Button
                    variant="destructive"
                    disabled={
                      createDeletionMutation.isPending ||
                      deletionReason.trim().length < 5 ||
                      confirmationPhrase.trim() !== expectedPhrase
                    }
                    onClick={() => createDeletionMutation.mutate()}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Schedule Shop Deletion
                  </Button>

                  {(deletionRequestsQuery.data ?? []).length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Status</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Scheduled For</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(deletionRequestsQuery.data ?? []).map((req) => (
                          <TableRow key={req.id}>
                            <TableCell>
                              <Badge variant="outline">{req.status}</Badge>
                            </TableCell>
                            <TableCell className="text-sm">{req.reason}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {new Date(req.scheduledFor).toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right">
                              {req.status === 'PENDING' || req.status === 'SCHEDULED' ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={cancelDeletionMutation.isPending}
                                  onClick={() => cancelDeletionMutation.mutate(req.id)}
                                >
                                  Cancel Request
                                </Button>
                              ) : null}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
