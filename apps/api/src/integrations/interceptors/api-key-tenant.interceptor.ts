import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { runWithTenantContext } from '../../common/tenancy/tenant-context.js';
import type { ApiKeyRequestContext } from '../decorators/current-api-key.decorator.js';

@Injectable()
export class ApiKeyTenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ apiKeyContext?: ApiKeyRequestContext }>();
    const tenantId = request.apiKeyContext?.tenantId;

    if (!tenantId) {
      return next.handle();
    }

    return new Observable((subscriber) => {
      runWithTenantContext({ tenantId }, () => {
        const subscription = next.handle().subscribe({
          next: (val) => subscriber.next(val),
          error: (err) => subscriber.error(err),
          complete: () => subscriber.complete(),
        });
        return () => subscription.unsubscribe();
      });
    });
  }
}
