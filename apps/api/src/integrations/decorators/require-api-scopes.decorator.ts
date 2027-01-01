import { SetMetadata } from '@nestjs/common';
import type { ApiKeyScope } from '@dokandesk/shared';

export const API_SCOPES_KEY = 'required_api_scopes';

export const RequireApiScopes = (...scopes: ApiKeyScope[]) =>
  SetMetadata(API_SCOPES_KEY, scopes);
