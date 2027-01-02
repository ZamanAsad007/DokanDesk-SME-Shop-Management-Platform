import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApprovalActionType,
  ApprovalRequestStatus,
  ApprovalThresholdOperator,
  Permission,
  Role,
} from '@dokandesk/shared';
import {
  Bell,
  Check,
  CheckCheck,
  ClipboardCheck,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { approvalsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { ApprovalRequestRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const ACTION_LABELS: Record<string, string> = {
  STOCK_ADJUSTMENT: 'Stock Adjustment',
  DISCOUNT_OVERRIDE: 'Discount Override (%)',
  EXPENSE: 'Expense (paisa)',
  PRICE_CHANGE: 'Price Change (%)',
};

export function ApprovalsPage() {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canReview = hasPermission(Permission.APPROVALS_REVIEW);
  const canManageRules = hasPermission(Permission.APPROVALS_MANAGE);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [reviewDialog, setReviewDialog] = useState<{
    req: ApprovalRequestRecord;
    mode: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');

  // Create Rule Form State
  const [ruleName, setRuleName] = useState('');
  const [ruleActionType, setRuleActionType] = useState<ApprovalActionType>(
    ApprovalActionType.STOCK_ADJUSTMENT,
  );
  const [ruleOperator, setRuleOperator] = useState<ApprovalThresholdOperator>(
    ApprovalThresholdOperator.GT,
  );
  const [ruleThreshold, setRuleThreshold] = useState('10');
  const [ruleDescription, setRuleDescription] = useState('');

  const requestsQuery = useQuery({
    queryKey: ['approvals', 'requests', { statusFilter, actionFilter, mineOnly, page }],
    queryFn: () =>
      approvalsApi.listRequests({
        status:
          statusFilter !== 'ALL' ? (statusFilter as ApprovalRequestStatus) : undefined,
        actionType:
          actionFilter !== 'ALL' ? (actionFilter as ApprovalActionType) : undefined,
        mine: mineOnly || undefined,
        page,
        limit: 20,
      }),
  });

  const notificationsQuery = useQuery({
    queryKey: ['approvals', 'notifications'],
    queryFn: () => approvalsApi.listNotifications(false),
  });

  const rulesQuery = useQuery({
    queryKey: ['approvals', 'rules'],
    queryFn: () => approvalsApi.listRules(),
    enabled: hasPermission(Permission.APPROVALS_VIEW),
  });

  const invalidateApprovals = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['approvals', 'requests'] }),
      queryClient.invalidateQueries({ queryKey: ['approvals', 'notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['approvals', 'rules'] }),
    ]);
  };

  const approveMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      approvalsApi.approveRequest(id, note),
    onSuccess: async (res) => {
      if (res.alreadyProcessed) {
        toast.info('Request was already approved (no-op)');
      } else {
        toast.success('Approval confirmed and action executed');
      }
      setReviewDialog(null);
      setReviewNote('');
      await invalidateApprovals();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to approve request')),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) =>
      approvalsApi.rejectRequest(id, note),
    onSuccess: async () => {
      toast.success('Request rejected');
      setReviewDialog(null);
      setReviewNote('');
      await invalidateApprovals();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to reject request')),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => approvalsApi.cancelRequest(id),
    onSuccess: async () => {
      toast.success('Request cancelled');
      await invalidateApprovals();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to cancel request')),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => approvalsApi.markNotificationRead(id),
    onSuccess: () => invalidateApprovals(),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => approvalsApi.markAllNotificationsRead(),
    onSuccess: async () => {
      toast.success('All notifications marked read');
      await invalidateApprovals();
    },
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      approvalsApi.createRule({
        name: ruleName.trim(),
        actionType: ruleActionType,
        thresholdValue: Number(ruleThreshold) || 0,
        thresholdOperator: ruleOperator,
        approverRoles: [Role.OWNER, Role.MANAGER, Role.ACCOUNTANT],
        description: ruleDescription.trim() || undefined,
      }),
    onSuccess: async () => {
      setRuleName('');
      setRuleThreshold('10');
      setRuleDescription('');
      toast.success('Approval rule created');
      await invalidateApprovals();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create rule')),
  });

  const toggleRuleMutation = useMutation({
    mutationFn: ({ id, isEnabled }: { id: string; isEnabled: boolean }) =>
      approvalsApi.updateRule(id, { isEnabled }),
    onSuccess: () => invalidateApprovals(),
    onError: (err) => toast.error(formatApiError(err, 'Failed to update rule')),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => approvalsApi.deleteRule(id),
    onSuccess: async () => {
      toast.success('Rule deleted');
      await invalidateApprovals();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete rule')),
  });

  const requests = requestsQuery.data?.items ?? [];
  const meta = requestsQuery.data?.meta;
  const notifications = notificationsQuery.data?.items ?? [];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maker-Checker Approvals Inbox"
        description="Review high-risk stock adjustments, discount overrides, expenses, and price changes with strict maker-checker separation."
        actions={
          unreadCount > 0 ? (
            <Badge variant="destructive" className="gap-1.5">
              <Bell className="h-3.5 w-3.5" />
              {unreadCount} unread notification{unreadCount === 1 ? '' : 's'}
            </Badge>
          ) : null
        }
      />

      <Tabs defaultValue="inbox" className="space-y-4">
        <TabsList>
          <TabsTrigger value="inbox">Approvals Inbox</TabsTrigger>
          <TabsTrigger value="notifications">
            Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
          </TabsTrigger>
          {hasPermission(Permission.APPROVALS_VIEW) ? (
            <TabsTrigger value="rules">Approval Rules</TabsTrigger>
          ) : null}
        </TabsList>

        {/* TAB 1: INBOX */}
        <TabsContent value="inbox" className="space-y-4">
          <Card>
            <CardContent className="pt-6">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label>Status</Label>
                  <Select
                    value={statusFilter}
                    onValueChange={(v) => {
                      setStatusFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Statuses</SelectItem>
                      <SelectItem value="PENDING">Pending</SelectItem>
                      <SelectItem value="APPROVED">Approved</SelectItem>
                      <SelectItem value="REJECTED">Rejected</SelectItem>
                      <SelectItem value="CANCELLED">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label>Action Type</Label>
                  <Select
                    value={actionFilter}
                    onValueChange={(v) => {
                      setActionFilter(v);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Types</SelectItem>
                      <SelectItem value="STOCK_ADJUSTMENT">Stock Adjustment</SelectItem>
                      <SelectItem value="DISCOUNT_OVERRIDE">Discount Override</SelectItem>
                      <SelectItem value="EXPENSE">Expense</SelectItem>
                      <SelectItem value="PRICE_CHANGE">Price Change</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-end gap-2 pb-1">
                  <Switch
                    id="mine-only"
                    checked={mineOnly}
                    onCheckedChange={(v) => {
                      setMineOnly(v);
                      setPage(1);
                    }}
                  />
                  <Label htmlFor="mine-only">Only my requests</Label>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              {requestsQuery.isLoading ? (
                <div className="p-6 space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : requests.length === 0 ? (
                <EmptyState
                  icon={ClipboardCheck}
                  title="No approval requests"
                  description="Requests triggered by approval rules appear here for review."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Request</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Requester</TableHead>
                      <TableHead>Metric / Threshold</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requests.map((req) => {
                      const isOwn = req.requestedBy === user?.id;
                      const isPending = req.status === ApprovalRequestStatus.PENDING;
                      return (
                        <TableRow key={req.id}>
                          <TableCell>
                            <p className="font-medium text-sm">{req.title}</p>
                            {req.reason ? (
                              <p className="text-xs text-muted-foreground">{req.reason}</p>
                            ) : null}
                            <p className="text-[11px] text-muted-foreground">
                              {new Date(req.createdAt).toLocaleString()}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {ACTION_LABELS[req.actionType] ?? req.actionType}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <p className="text-sm">{req.requester?.name ?? 'Unknown'}</p>
                            <p className="text-xs text-muted-foreground">{req.requester?.role}</p>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {req.metricValue} / {req.thresholdValue}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                req.status === 'APPROVED'
                                  ? 'default'
                                  : req.status === 'PENDING'
                                    ? 'secondary'
                                    : 'outline'
                              }
                            >
                              {req.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              {isPending && canReview && !isOwn ? (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      setReviewDialog({ req, mode: 'APPROVE' })
                                    }
                                  >
                                    <Check className="mr-1 h-3.5 w-3.5" />
                                    Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setReviewDialog({ req, mode: 'REJECT' })
                                    }
                                  >
                                    <X className="mr-1 h-3.5 w-3.5" />
                                    Reject
                                  </Button>
                                </>
                              ) : null}
                              {isPending && isOwn ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={cancelMutation.isPending}
                                  onClick={() => cancelMutation.mutate(req.id)}
                                >
                                  Cancel (Self-approval blocked)
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {meta && (meta.totalPages ?? 1) > 1 ? (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                Page {meta.page ?? page} of {meta.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= (meta.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </TabsContent>

        {/* TAB 2: NOTIFICATIONS */}
        <TabsContent value="notifications" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Inbox Notifications</CardTitle>
                <CardDescription>Real-time alerts for pending and reviewed requests.</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={unreadCount === 0 || markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
              >
                <CheckCheck className="mr-1.5 h-4 w-4" />
                Mark All Read
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {notifications.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No approval notifications yet.
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-start justify-between gap-4 rounded-lg border p-3 ${
                      n.isRead ? 'opacity-70' : 'border-primary/40 bg-primary/5'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium">{n.title}</p>
                      <p className="text-xs text-muted-foreground">{n.message}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!n.isRead ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => markReadMutation.mutate(n.id)}
                      >
                        Mark read
                      </Button>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: RULES */}
        {hasPermission(Permission.APPROVALS_VIEW) ? (
          <TabsContent value="rules" className="space-y-4">
            {canManageRules ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4" />
                    Add Maker-Checker Rule
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="space-y-1">
                    <Label htmlFor="rule-name">Rule Name</Label>
                    <Input
                      id="rule-name"
                      placeholder="e.g. Stock Adj > 10"
                      value={ruleName}
                      onChange={(e) => setRuleName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Action Type</Label>
                    <Select
                      value={ruleActionType}
                      onValueChange={(v) => setRuleActionType(v as ApprovalActionType)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="STOCK_ADJUSTMENT">Stock Adjustment (qty)</SelectItem>
                        <SelectItem value="DISCOUNT_OVERRIDE">Discount Override (%)</SelectItem>
                        <SelectItem value="EXPENSE">Expense (paisa)</SelectItem>
                        <SelectItem value="PRICE_CHANGE">Price Change (%)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Operator</Label>
                    <Select
                      value={ruleOperator}
                      onValueChange={(v) => setRuleOperator(v as ApprovalThresholdOperator)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="GT">Strictly Over (&gt;)</SelectItem>
                        <SelectItem value="GTE">At Least (&gt;=)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rule-threshold">Threshold</Label>
                    <Input
                      id="rule-threshold"
                      type="number"
                      min={0}
                      value={ruleThreshold}
                      onChange={(e) => setRuleThreshold(e.target.value)}
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      className="w-full"
                      disabled={createRuleMutation.isPending || ruleName.trim().length < 2}
                      onClick={() => createRuleMutation.mutate()}
                    >
                      <Plus className="mr-1.5 h-4 w-4" />
                      Create Rule
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rule</TableHead>
                      <TableHead>Action Type</TableHead>
                      <TableHead>Threshold</TableHead>
                      <TableHead>Enabled</TableHead>
                      <TableHead className="text-right">Delete</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(rulesQuery.data ?? []).map((rule) => (
                      <TableRow key={rule.id}>
                        <TableCell>
                          <p className="font-medium text-sm">{rule.name}</p>
                          {rule.description ? (
                            <p className="text-xs text-muted-foreground">{rule.description}</p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {ACTION_LABELS[rule.actionType] ?? rule.actionType}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {rule.thresholdOperator === 'GTE' ? '>=' : '>'} {rule.thresholdValue}
                        </TableCell>
                        <TableCell>
                          <Switch
                            disabled={!canManageRules}
                            checked={rule.isEnabled}
                            onCheckedChange={(checked) =>
                              toggleRuleMutation.mutate({ id: rule.id, isEnabled: checked })
                            }
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          {canManageRules ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => deleteRuleMutation.mutate(rule.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>

      <Dialog open={Boolean(reviewDialog)} onOpenChange={(o) => !o && setReviewDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reviewDialog?.mode === 'APPROVE'
                ? 'Approve & Execute Request'
                : 'Reject Approval Request'}
            </DialogTitle>
            <DialogDescription>{reviewDialog?.req.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {reviewDialog?.req.beforeSnapshot ? (
              <pre className="max-h-40 overflow-auto rounded border bg-muted/50 p-2.5 text-xs">
                {JSON.stringify(reviewDialog.req.beforeSnapshot, null, 2)}
              </pre>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="review-note">Reviewer Note (optional)</Label>
              <Input
                id="review-note"
                placeholder="Reason or verification reference..."
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewDialog(null)}>
              Cancel
            </Button>
            {reviewDialog?.mode === 'APPROVE' ? (
              <Button
                disabled={approveMutation.isPending}
                onClick={() =>
                  reviewDialog &&
                  approveMutation.mutate({
                    id: reviewDialog.req.id,
                    note: reviewNote.trim() || undefined,
                  })
                }
              >
                Confirm Approve
              </Button>
            ) : (
              <Button
                variant="destructive"
                disabled={rejectMutation.isPending}
                onClick={() =>
                  reviewDialog &&
                  rejectMutation.mutate({
                    id: reviewDialog.req.id,
                    note: reviewNote.trim() || undefined,
                  })
                }
              >
                Confirm Reject
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
