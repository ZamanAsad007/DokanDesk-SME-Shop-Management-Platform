import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  Inject,
  Optional,
} from '@nestjs/common';
import { TokenService } from '../services/token.service.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { ApiErrorCode } from '@dokandesk/shared';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Optional() @Inject(PrismaService) private readonly prisma?: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Bearer authorization header is required',
      });
    }

    const token = authHeader.slice(7).trim();
    const payload = this.tokenService.verifyAccessToken(token);

    // If an x-tenant-id header is also supplied, it must match the token's tenant
    const headerTenantId = request.headers['x-tenant-id'];
    if (headerTenantId && headerTenantId !== payload.tenantId) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Tenant mismatch between token and header',
      });
    }

    const requestUrl = String(request.originalUrl || request.url || '');
    const isSuperAdminRoute =
      payload.superAdmin === true && requestUrl.includes('/super-admin');

    if (this.prisma && !isSuperAdminRoute) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: payload.tenantId },
        select: { status: true },
      });
      if (tenant && tenant.status === 'SUSPENDED') {
        throw new ForbiddenException({
          code: ApiErrorCode.TENANT_SUSPENDED,
          message: 'This shop has been suspended. Please contact platform support.',
        });
      }
    }

    request.user = payload;
    return true;
  }
}
