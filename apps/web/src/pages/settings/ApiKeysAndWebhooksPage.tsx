import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALL_API_KEY_SCOPES,
  ALL_WEBHOOK_EVENTS,
  ApiKeyScope,
  WebhookDeliveryStatus,
  WebhookEvent,
} from '@dokandesk/shared';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCw,
  Send,
  ShieldOff,
  Trash2,
  Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import { integrationsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { ApiKeyRecord, WebhookDeliveryRecord, WebhookEndpointRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const SCOPE_LABELS: Record<ApiKeyScope, string> = {
  [ApiKeyScope.PRODUCTS_READ]: 'Read Products (products:read)',
  [ApiKeyScope.STOCK_READ]: 'Read Stock (stock:read)',
  [ApiKeyScope.ORDERS_CREATE]: 'Create Orders (orders:create)',
  [ApiKeyScope.ORDERS_READ]: 'Read Orders (orders:read)',
  [ApiKeyScope.SALES_READ]: 'Read Sales (sales:read)',
};

const EVENT_LABELS: Record<WebhookEvent, string> = {
  [WebhookEvent.SALE_CREATED]: 'sale.created',
  [WebhookEvent.STOCK_LOW]: 'stock.low',
  [WebhookEvent.ORDER_CREATED]: 'order.created',
};

function deliveryStatusVariant(
  status: WebhookDeliveryRecord['status'],
): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case WebhookDeliveryStatus.DELIVERED:
      return 'default';
    case WebhookDeliveryStatus.FAILED:
      return 'destructive';
    case WebhookDeliveryStatus.RETRYING:
      return 'secondary';
    default:
      return 'outline';
  }
}

export function ApiKeysAndWebhooksPage() {
  const queryClient = useQueryClient();

  // One-time revealed credentials
  const [revealedApiKey, setRevealedApiKey] = useState<{ name: string; rawKey: string } | null>(
    null,
  );
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<{
    name: string;
    signingSecret: string;
  } | null>(null);

  // Create API key dialog state
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyDescription, setKeyDescription] = useState('');
  const [keyRateLimit, setKeyRateLimit] = useState('60');
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
    ApiKeyScope.PRODUCTS_READ,
    ApiKeyScope.STOCK_READ,
  ]);

  // Create webhook endpoint dialog state
  const [createWebhookOpen, setCreateWebhookOpen] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [hookMaxRetries, setHookMaxRetries] = useState('5');
  const [hookTimeoutMs, setHookTimeoutMs] = useState('5000');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEvent[]>([
    WebhookEvent.SALE_CREATED,
    WebhookEvent.STOCK_LOW,
    WebhookEvent.ORDER_CREATED,
  ]);

  // Delivery filters
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState<
    'ALL' | WebhookDeliveryStatus
  >('ALL');
  const [deliveryEventFilter, setDeliveryEventFilter] = useState<'ALL' | WebhookEvent>('ALL');

  const apiKeysQuery = useQuery({
    queryKey: ['integrations', 'api-keys'],
    queryFn: () => integrationsApi.listApiKeys({ page: 1, limit: 50 }),
  });

  const endpointsQuery = useQuery({
    queryKey: ['integrations', 'webhook-endpoints'],
    queryFn: () => integrationsApi.listWebhookEndpoints(),
  });

  const deliveriesQuery = useQuery({
    queryKey: ['integrations', 'webhook-deliveries', deliveryStatusFilter, deliveryEventFilter],
    queryFn: () =>
      integrationsApi.listWebhookDeliveries({
        status: deliveryStatusFilter === 'ALL' ? undefined : deliveryStatusFilter,
        eventType: deliveryEventFilter === 'ALL' ? undefined : deliveryEventFilter,
        page: 1,
        limit: 30,
      }),
  });

  const createApiKeyMutation = useMutation({
    mutationFn: () => {
      if (!keyName.trim()) throw new Error('Key name is required');
      if (selectedScopes.length === 0) throw new Error('Select at least one scope');
      return integrationsApi.createApiKey({
        name: keyName.trim(),
        description: keyDescription.trim() || undefined,
        scopes: selectedScopes,
        rateLimitPerMinute: Number(keyRateLimit) || 60,
      });
    },
    onSuccess: (res) => {
      setRevealedApiKey({ name: res.apiKey.name, rawKey: res.rawKey });
      setCreateKeyOpen(false);
      setKeyName('');
      setKeyDescription('');
      setKeyRateLimit('60');
      queryClient.invalidateQueries({ queryKey: ['integrations', 'api-keys'] });
      toast.success('API key created — copy it now, it will not be shown again');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create API key')),
  });

  const rotateApiKeyMutation = useMutation({
    mutationFn: (key: ApiKeyRecord) => integrationsApi.rotateApiKey(key.id),
    onSuccess: (res) => {
      setRevealedApiKey({ name: res.apiKey.name, rawKey: res.rawKey });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'api-keys'] });
      toast.success('API key rotated — previous key revoked immediately');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to rotate API key')),
  });

  const revokeApiKeyMutation = useMutation({
    mutationFn: (id: string) => integrationsApi.revokeApiKey(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations', 'api-keys'] });
      toast.success('API key revoked');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to revoke API key')),
  });

  const createWebhookMutation = useMutation({
    mutationFn: () => {
      if (!hookName.trim()) throw new Error('Endpoint name is required');
      if (!hookUrl.trim()) throw new Error('Webhook URL is required');
      if (selectedEvents.length === 0) throw new Error('Select at least one event');
      return integrationsApi.createWebhookEndpoint({
        name: hookName.trim(),
        url: hookUrl.trim(),
        events: selectedEvents,
        maxRetries: Number(hookMaxRetries) || 5,
        timeoutMs: Number(hookTimeoutMs) || 5000,
      });
    },
    onSuccess: (res) => {
      setRevealedWebhookSecret({ name: res.endpoint.name, signingSecret: res.signingSecret });
      setCreateWebhookOpen(false);
      setHookName('');
      setHookUrl('');
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      toast.success('Webhook endpoint created — save the signing secret now');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create webhook endpoint')),
  });

  const toggleWebhookMutation = useMutation({
    mutationFn: (endpoint: WebhookEndpointRecord) =>
      integrationsApi.updateWebhookEndpoint(endpoint.id, { isActive: !endpoint.is_active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      toast.success('Webhook endpoint updated');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update webhook endpoint')),
  });

  const rotateWebhookSecretMutation = useMutation({
    mutationFn: (endpoint: WebhookEndpointRecord) =>
      integrationsApi.rotateWebhookSecret(endpoint.id),
    onSuccess: (res) => {
      setRevealedWebhookSecret({ name: res.endpoint.name, signingSecret: res.signingSecret });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      toast.success('Webhook signing secret rotated');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to rotate webhook secret')),
  });

  const testWebhookMutation = useMutation({
    mutationFn: (id: string) => integrationsApi.testWebhookEndpoint(id),
    onSuccess: (delivery) => {
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      if (delivery?.status === WebhookDeliveryStatus.DELIVERED) {
        toast.success(`Test delivery succeeded (HTTP ${delivery.response_status ?? 200})`);
      } else {
        toast.error(delivery?.error_message || 'Test delivery failed');
      }
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to trigger test webhook')),
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: (id: string) => integrationsApi.deleteWebhookEndpoint(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-deliveries'] });
      toast.success('Webhook endpoint deleted');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete webhook endpoint')),
  });

  const redeliverMutation = useMutation({
    mutationFn: (deliveryId: string) => integrationsApi.redeliverWebhook(deliveryId),
    onSuccess: (delivery) => {
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'webhook-endpoints'] });
      if (delivery?.status === WebhookDeliveryStatus.DELIVERED) {
        toast.success('Webhook redelivered successfully');
      } else {
        toast.error(delivery?.error_message || 'Redelivery attempt failed');
      }
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to redeliver webhook')),
  });

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const toggleEvent = (event: WebhookEvent) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event],
    );
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error('Clipboard permission denied — copy manually');
    }
  };

  const apiKeys = apiKeysQuery.data?.data ?? [];
  const endpoints = endpointsQuery.data ?? [];
  const deliveries = deliveriesQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Public API, API Keys & Webhooks"
        description="Issue scoped hashed API keys for /public/v1 and subscribe to HMAC-signed shop events."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" asChild>
              <a href="/public/v1/docs" target="_blank" rel="noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" />
                Public API v1 Docs
              </a>
            </Button>
            <Button onClick={() => setCreateKeyOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New API Key
            </Button>
          </div>
        }
      />

      {revealedApiKey && (
        <Card className="border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" />
              Save API Key Now ({revealedApiKey.name})
            </CardTitle>
            <CardDescription className="text-amber-800 dark:text-amber-300">
              This raw key is shown only once and stored hashed. Send it in the{' '}
              <code>x-api-key</code> header for <code>/public/v1/*</code> requests.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <code
              data-testid="revealed-api-key"
              className="flex-1 rounded border bg-background px-3 py-2 font-mono text-xs break-all"
            >
              {revealedApiKey.rawKey}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void copyText(revealedApiKey.rawKey, 'API key')}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRevealedApiKey(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      {revealedWebhookSecret && (
        <Card className="border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" />
              Save Webhook Signing Secret ({revealedWebhookSecret.name})
            </CardTitle>
            <CardDescription className="text-amber-800 dark:text-amber-300">
              Shown once. Verify <code>X-DokanDesk-Signature</code> using HMAC-SHA256 over{' '}
              <code>{'{timestamp}.{rawBody}'}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <code
              data-testid="revealed-webhook-secret"
              className="flex-1 rounded border bg-background px-3 py-2 font-mono text-xs break-all"
            >
              {revealedWebhookSecret.signingSecret}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void copyText(revealedWebhookSecret.signingSecret, 'Signing secret')
              }
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRevealedWebhookSecret(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="api-keys" className="space-y-4">
        <TabsList>
          <TabsTrigger value="api-keys">
            <KeyRound className="mr-2 h-4 w-4" />
            API Keys ({apiKeys.length})
          </TabsTrigger>
          <TabsTrigger value="webhooks">
            <Webhook className="mr-2 h-4 w-4" />
            Webhooks & Delivery Log ({endpoints.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="api-keys" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Tenant API Keys</CardTitle>
                <CardDescription>
                  Hashed credentials with per-key rate limits and granular scopes for{' '}
                  <code>/public/v1</code>.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => apiKeysQuery.refetch()}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Refresh
              </Button>
            </CardHeader>
            <CardContent>
              {apiKeysQuery.isLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : apiKeys.length === 0 ? (
                <EmptyState
                  icon={KeyRound}
                  title="No API keys yet"
                  description="Generate an API key to let external scripts or storefronts read products, stock, sales, or create orders."
                  action={
                    <Button onClick={() => setCreateKeyOpen(true)}>
                      <Plus className="mr-2 h-4 w-4" />
                      Create First API Key
                    </Button>
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Prefix</TableHead>
                      <TableHead>Scopes</TableHead>
                      <TableHead>Rate Limit</TableHead>
                      <TableHead>Last Used</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {apiKeys.map((key) => (
                      <TableRow key={key.id}>
                        <TableCell>
                          <div className="font-medium">{key.name}</div>
                          {key.description && (
                            <div className="text-xs text-muted-foreground">{key.description}</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                            {key.key_prefix}•••
                          </code>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {key.scopes.map((scope) => (
                              <Badge key={scope} variant="outline" className="text-xs">
                                {scope}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>{key.rate_limit_per_minute}/min</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {key.last_used_at
                            ? new Date(key.last_used_at).toLocaleString()
                            : 'Never'}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={key.status === 'ACTIVE' ? 'default' : 'destructive'}
                          >
                            {key.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {key.status === 'ACTIVE' && (
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={rotateApiKeyMutation.isPending}
                                onClick={() => rotateApiKeyMutation.mutate(key)}
                              >
                                <RotateCw className="mr-1 h-3.5 w-3.5" />
                                Rotate
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={revokeApiKeyMutation.isPending}
                                onClick={() => revokeApiKeyMutation.mutate(key.id)}
                              >
                                <ShieldOff className="mr-1 h-3.5 w-3.5" />
                                Revoke
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="webhooks" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Webhook Endpoints</CardTitle>
                <CardDescription>
                  Receive HMAC-SHA256 signed payloads with automatic retries and backoff.
                </CardDescription>
              </div>
              <Button onClick={() => setCreateWebhookOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                New Endpoint
              </Button>
            </CardHeader>
            <CardContent>
              {endpointsQuery.isLoading ? (
                <Skeleton className="h-36 w-full" />
              ) : endpoints.length === 0 ? (
                <EmptyState
                  icon={Webhook}
                  title="No webhook endpoints configured"
                  description="Subscribe an HTTPS endpoint to sale.created, stock.low, or order.created."
                  action={
                    <Button onClick={() => setCreateWebhookOpen(true)}>
                      <Plus className="mr-2 h-4 w-4" />
                      Add Webhook Endpoint
                    </Button>
                  }
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Endpoint</TableHead>
                      <TableHead>Events</TableHead>
                      <TableHead>Secret</TableHead>
                      <TableHead>Active</TableHead>
                      <TableHead>Health</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {endpoints.map((ep) => (
                      <TableRow key={ep.id}>
                        <TableCell>
                          <div className="font-medium">{ep.name}</div>
                          <div className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                            {ep.url}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {ep.events.map((ev) => (
                              <Badge key={ev} variant="secondary" className="text-xs">
                                {ev}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                            {ep.secret_prefix}•••
                          </code>
                        </TableCell>
                        <TableCell>
                          <Switch
                            checked={ep.is_active}
                            onCheckedChange={() => toggleWebhookMutation.mutate(ep)}
                          />
                        </TableCell>
                        <TableCell className="text-xs">
                          {ep.consecutive_failures > 0 ? (
                            <Badge variant="destructive">
                              {ep.consecutive_failures} consecutive fail(s)
                            </Badge>
                          ) : (
                            <Badge variant="outline">Healthy</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={testWebhookMutation.isPending}
                              onClick={() => testWebhookMutation.mutate(ep.id)}
                            >
                              <Send className="mr-1 h-3.5 w-3.5" />
                              Test
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={rotateWebhookSecretMutation.isPending}
                              onClick={() => rotateWebhookSecretMutation.mutate(ep)}
                            >
                              <RotateCw className="mr-1 h-3.5 w-3.5" />
                              Rotate Secret
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={deleteWebhookMutation.isPending}
                              onClick={() => deleteWebhookMutation.mutate(ep.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Delivery Log</CardTitle>
                <CardDescription>
                  Inspect delivery attempts, HTTP status codes, and trigger manual redelivery.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={deliveryEventFilter}
                  onValueChange={(val) => setDeliveryEventFilter(val as 'ALL' | WebhookEvent)}
                >
                  <SelectTrigger className="w-40">
                    <SelectValue placeholder="All events" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Events</SelectItem>
                    {ALL_WEBHOOK_EVENTS.map((ev) => (
                      <SelectItem key={ev} value={ev}>
                        {ev}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={deliveryStatusFilter}
                  onValueChange={(val) =>
                    setDeliveryStatusFilter(val as 'ALL' | WebhookDeliveryStatus)
                  }
                >
                  <SelectTrigger className="w-36">
                    <SelectValue placeholder="All statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    {Object.values(WebhookDeliveryStatus).map((st) => (
                      <SelectItem key={st} value={st}>
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {deliveriesQuery.isLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : deliveries.length === 0 ? (
                <EmptyState
                  icon={Webhook}
                  title="No webhook deliveries yet"
                  description="Deliveries will appear here once events occur or you send a test webhook."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Event</TableHead>
                      <TableHead>Endpoint</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Attempts</TableHead>
                      <TableHead>HTTP</TableHead>
                      <TableHead>Time</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deliveries.map((del) => (
                      <TableRow key={del.id}>
                        <TableCell>
                          <div className="font-mono text-xs font-medium">{del.event_type}</div>
                          <div className="text-[11px] text-muted-foreground">{del.event_id}</div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {del.webhook_endpoint?.name ?? del.webhook_endpoint_id}
                        </TableCell>
                        <TableCell>
                          <Badge variant={deliveryStatusVariant(del.status)}>{del.status}</Badge>
                          {del.error_message && (
                            <div className="mt-1 max-w-xs truncate text-[11px] text-destructive">
                              {del.error_message}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {del.attempt_count}/{del.max_attempts}
                          {del.manual_redelivery_count > 0 && (
                            <span className="ml-1 text-muted-foreground">
                              (+{del.manual_redelivery_count} manual)
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {del.response_status ?? '—'}
                          {del.duration_ms !== null ? ` (${del.duration_ms}ms)` : ''}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(del.created_at).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={redeliverMutation.isPending}
                            onClick={() => redeliverMutation.mutate(del.id)}
                          >
                            <RotateCw className="mr-1 h-3.5 w-3.5" />
                            Redeliver
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create API Key Dialog */}
      <Dialog open={createKeyOpen} onOpenChange={setCreateKeyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create API Key</DialogTitle>
            <DialogDescription>
              The generated key is shown once and stored hashed. Pick only the scopes needed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="api-key-name">Key Name</Label>
              <Input
                id="api-key-name"
                placeholder="e.g. Daily Sales Spreadsheet Sync"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="api-key-desc">Description (optional)</Label>
              <Input
                id="api-key-desc"
                placeholder="Used by Google Sheets / Python export job"
                value={keyDescription}
                onChange={(e) => setKeyDescription(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="api-key-rate">Rate Limit (requests per minute)</Label>
              <Input
                id="api-key-rate"
                type="number"
                min={1}
                max={6000}
                value={keyRateLimit}
                onChange={(e) => setKeyRateLimit(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Scopes</Label>
              <div className="space-y-2 rounded border p-3">
                {ALL_API_KEY_SCOPES.map((scope) => (
                  <label key={scope} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    <span>{SCOPE_LABELS[scope]}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateKeyOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createApiKeyMutation.isPending}
              onClick={() => createApiKeyMutation.mutate()}
            >
              Generate API Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Webhook Endpoint Dialog */}
      <Dialog open={createWebhookOpen} onOpenChange={setCreateWebhookOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Webhook Endpoint</DialogTitle>
            <DialogDescription>
              DokanDesk signs every event payload with HMAC-SHA256 and retries failures with
              exponential backoff.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="webhook-name">Endpoint Name</Label>
              <Input
                id="webhook-name"
                placeholder="e.g. ERP Order Receiver"
                value={hookName}
                onChange={(e) => setHookName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="webhook-url">Target URL</Label>
              <Input
                id="webhook-url"
                placeholder="https://example.com/webhooks/dokandesk"
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="webhook-retries">Max Retries</Label>
                <Input
                  id="webhook-retries"
                  type="number"
                  min={1}
                  max={10}
                  value={hookMaxRetries}
                  onChange={(e) => setHookMaxRetries(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="webhook-timeout">Timeout (ms)</Label>
                <Input
                  id="webhook-timeout"
                  type="number"
                  min={1000}
                  max={30000}
                  value={hookTimeoutMs}
                  onChange={(e) => setHookTimeoutMs(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Subscribed Events</Label>
              <div className="space-y-2 rounded border p-3">
                {ALL_WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedEvents.includes(ev)}
                      onChange={() => toggleEvent(ev)}
                    />
                    <span className="font-mono text-xs">{EVENT_LABELS[ev]}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateWebhookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createWebhookMutation.isPending}
              onClick={() => createWebhookMutation.mutate()}
            >
              Create Endpoint
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
