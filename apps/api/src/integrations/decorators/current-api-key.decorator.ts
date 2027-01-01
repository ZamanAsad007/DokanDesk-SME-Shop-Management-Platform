import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { ApiKeyScope } from '@dokandesk/shared';

export interface ApiKeyRequestContext {
  id: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  currency: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
}

export const CurrentApiKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ApiKeyRequestContext => {
    const request = ctx.switchToHttp().getRequest();
    return request.apiKeyContext;
  },
);
