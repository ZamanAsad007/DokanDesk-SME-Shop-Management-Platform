import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiErrorCode } from '@dokandesk/shared';
import { PrismaService } from '../../common/prisma/prisma.service.js';

export function getSuperAdminEmails(): string[] {
  return (process.env.SUPER_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !user.sub) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Authentication required',
      });
    }

    if (!user.superAdmin) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Super-admin privileges required',
      });
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.sub },
      select: { email: true, is_super_admin: true, status: true },
    });

    const isAllowed =
      dbUser &&
      dbUser.status === 'ACTIVE' &&
      (dbUser.is_super_admin || getSuperAdminEmails().includes(dbUser.email.toLowerCase()));

    if (!isAllowed) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Super-admin privileges required',
      });
    }

    return true;
  }
}
