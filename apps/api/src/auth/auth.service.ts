import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Inject,
  Optional,
} from '@nestjs/common';
import argon2 from 'argon2';
import crypto from 'node:crypto';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { TokenService } from './services/token.service.js';
import { LoginThrottlerService } from './services/throttler.service.js';
import { TotpService } from './services/totp.service.js';
import { RegisterShopDto } from './dto/register-shop.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { DemoLoginDto } from './dto/demo-login.dto.js';
import { env } from '../config/env.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto.js';
import {
  ApiErrorCode,
  getRolePermissions,
  isTotpEligibleRole,
  Role,
  type DisableTwoFactorInput,
  type VerifyTwoFactorLoginInput,
} from '@dokandesk/shared';
import { AppLoggerService } from '../common/logger/logger.service.js';
import { getSuperAdminEmails } from './guards/super-admin.guard.js';

export interface SessionClientMeta {
  ipAddress?: string;
  userAgent?: string;
  deviceName?: string;
}

function deriveDeviceName(userAgent?: string, explicitDeviceName?: string): string {
  if (explicitDeviceName && explicitDeviceName.trim().length > 0) {
    return explicitDeviceName.trim().slice(0, 128);
  }
  if (!userAgent) return 'Unknown Device';
  const ua = userAgent.toLowerCase();
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/')
      ? 'Chrome'
      : ua.includes('firefox/')
        ? 'Firefox'
        : ua.includes('safari/') && !ua.includes('chrome/')
          ? 'Safari'
          : ua.includes('curl')
            ? 'cURL'
            : ua.includes('supertest') || ua.includes('node')
              ? 'API Client'
              : 'Browser';
  const os = ua.includes('windows')
    ? 'Windows'
    : ua.includes('mac os') || ua.includes('macintosh')
      ? 'macOS'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('iphone') || ua.includes('ipad')
          ? 'iOS'
          : ua.includes('linux')
            ? 'Linux'
            : 'Unknown OS';
  return `${browser} on ${os}`;
}

@Injectable()
export class AuthService {
  private readonly totpService: TotpService;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(LoginThrottlerService) private readonly throttler: LoginThrottlerService,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
    @Optional() @Inject(TotpService) totpService?: TotpService,
  ) {
    this.totpService = totpService ?? new TotpService();
  }

  private isSuperAdmin(email: string, flag?: boolean): boolean {
    return Boolean(flag) || getSuperAdminEmails().includes(email.toLowerCase());
  }

  /**
   * Registers a new tenant shop, its main branch, and owner user in a single atomic transaction.
   */
  async registerShop(dto: RegisterShopDto, meta: SessionClientMeta = {}) {
    const existingTenant = await this.prisma.tenant.findUnique({
      where: { slug: dto.shopSlug },
    });
    if (existingTenant) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Shop slug '${dto.shopSlug}' is already taken`,
      });
    }

    const passwordHash = await argon2.hash(dto.ownerPassword);
    const defaultPlan = this.prisma.plan?.findUnique
      ? await this.prisma.plan.findUnique({ where: { code: 'STARTER' } })
      : null;

    const result = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.shopName,
          slug: dto.shopSlug,
          currency: dto.currency,
          vat_rate_percent: dto.vatRatePercent,
          allow_negative_stock: dto.allowNegativeStock,
          ...(defaultPlan ? { plan_id: defaultPlan.id } : {}),
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenant_id: tenant.id,
          name: 'Main Branch',
          code: 'MAIN',
          is_main: true,
          phone: dto.ownerPhone,
        },
      });

      const user = await tx.user.create({
        data: {
          tenant_id: tenant.id,
          email: dto.ownerEmail,
          name: dto.ownerName,
          phone: dto.ownerPhone,
          password_hash: passwordHash,
          role: Role.OWNER,
        },
      });

      await tx.userBranch.create({
        data: {
          tenant_id: tenant.id,
          user_id: user.id,
          branch_id: branch.id,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenant.id,
          user_id: user.id,
          action: 'REGISTER_SHOP',
          entity_type: 'Tenant',
          entity_id: tenant.id,
          new_values: {
            shopName: tenant.name,
            shopSlug: tenant.slug,
            ownerEmail: user.email,
          },
        },
      });

      return { tenant, branch, user };
    });

    const isSuperAdmin = this.isSuperAdmin(result.user.email, result.user.is_super_admin);
    const { rawToken, tokenHash, expiresAt } = this.tokenService.generateRefreshToken();
    const familyId = crypto.randomUUID();
    const session = this.prisma.userSession?.create
      ? await this.prisma.userSession.create({
          data: {
            tenant_id: result.tenant.id,
            user_id: result.user.id,
            family_id: familyId,
            device_name: deriveDeviceName(meta.userAgent, meta.deviceName),
            user_agent: meta.userAgent?.slice(0, 512) ?? null,
            ip_address: meta.ipAddress?.slice(0, 64) ?? null,
            expires_at: expiresAt,
          },
        })
      : null;

    const accessToken = this.tokenService.signAccessToken({
      sub: result.user.id,
      tenantId: result.tenant.id,
      role: result.user.role,
      email: result.user.email,
      name: result.user.name,
      branchId: result.branch.id,
      superAdmin: isSuperAdmin,
      ...(session ? { sid: session.id } : {}),
    });

    await this.prisma.refreshToken.create({
      data: {
        tenant_id: result.tenant.id,
        user_id: result.user.id,
        ...(session ? { session_id: session.id, family_id: familyId } : {}),
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    this.logger.log(`Shop '${result.tenant.name}' registered successfully`, 'AuthService');

    return {
      tenant: {
        id: result.tenant.id,
        name: result.tenant.name,
        slug: result.tenant.slug,
        currency: result.tenant.currency,
        vatRatePercent: Number(result.tenant.vat_rate_percent),
        allowNegativeStock: result.tenant.allow_negative_stock,
      },
      branch: {
        id: result.branch.id,
        name: result.branch.name,
        code: result.branch.code,
        isMain: result.branch.is_main,
      },
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        role: result.user.role,
        isSuperAdmin,
        totpEnabled: false,
        totpEligible: true,
        permissions: getRolePermissions(result.user.role as Role),
      },
      sessionId: session?.id ?? null,
      tokens: {
        accessToken,
        refreshToken: rawToken,
        tokenType: 'Bearer',
        expiresIn: 900,
      },
    };
  }

  /**
   * Authenticates a user with email + password, supporting optional tenant slug and 2FA challenge.
   */
  async login(dto: LoginDto, ip: string, meta: SessionClientMeta = {}) {
    const throttleKey = `${ip}:${dto.email}`;
    this.throttler.assertNotThrottled(throttleKey);

    let tenantId: string | undefined;

    if (dto.tenantSlug) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { slug: dto.tenantSlug },
      });
      if (!tenant) {
        this.throttler.recordFailedAttempt(throttleKey);
        throw new UnauthorizedException({
          code: ApiErrorCode.UNAUTHORIZED,
          message: 'Invalid credentials or tenant',
        });
      }
      tenantId = tenant.id;
    }

    const user = await this.prisma.user.findFirst({
      where: {
        email: dto.email,
        ...(tenantId ? { tenant_id: tenantId } : {}),
      },
      include: {
        tenant: true,
        user_branches: {
          include: { branch: true },
        },
      },
    });

    if (!user) {
      this.throttler.recordFailedAttempt(throttleKey);
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid credentials',
      });
    }

    if (user.status !== 'ACTIVE' || user.tenant.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'User account or shop is suspended/inactive',
      });
    }

    const isPasswordValid = await argon2.verify(user.password_hash, dto.password);
    if (!isPasswordValid) {
      this.throttler.recordFailedAttempt(throttleKey);
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid credentials',
      });
    }

    this.throttler.reset(throttleKey);

    if (user.totp_enabled) {
      const challengeId = crypto.randomUUID();
      const challengeExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await this.prisma.twoFactorChallenge.create({
        data: {
          id: challengeId,
          tenant_id: user.tenant_id,
          user_id: user.id,
          token_hash: this.tokenService.hashToken(challengeId),
          expires_at: challengeExpiresAt,
          ip_address: (meta.ipAddress ?? ip)?.slice(0, 64) ?? null,
          user_agent: meta.userAgent?.slice(0, 512) ?? null,
        },
      });

      const challengeToken = this.tokenService.signTwoFactorChallengeToken({
        sub: user.id,
        tenantId: user.tenant_id,
        challengeId,
      });

      return {
        requiresTwoFactor: true,
        challengeToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        },
      };
    }

    return this.issueSessionForUser(user, { ...meta, ipAddress: meta.ipAddress ?? ip });
  }

  /**
   * Completes login for a 2FA-enabled user using a TOTP code or single-use recovery code.
   */
  async verifyTwoFactorLogin(
    dto: VerifyTwoFactorLoginInput,
    ip: string,
    meta: SessionClientMeta = {},
  ) {
    const throttleKey = `2fa:${ip}`;
    this.throttler.assertNotThrottled(throttleKey);

    const payload = this.tokenService.verifyTwoFactorChallengeToken(dto.challengeToken);
    const challenge = await this.prisma.twoFactorChallenge.findFirst({
      where: {
        id: payload.challengeId,
        tenant_id: payload.tenantId,
        user_id: payload.sub,
      },
    });

    if (
      !challenge ||
      challenge.used_at !== null ||
      challenge.expires_at <= new Date() ||
      challenge.attempts >= 5
    ) {
      this.throttler.recordFailedAttempt(throttleKey);
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: '2FA challenge is invalid, expired, or exhausted',
      });
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, tenant_id: payload.tenantId },
      include: {
        tenant: true,
        user_branches: { include: { branch: true } },
      },
    });

    if (
      !user ||
      user.status !== 'ACTIVE' ||
      user.tenant.status !== 'ACTIVE' ||
      !user.totp_enabled ||
      !user.totp_secret_encrypted
    ) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'User account is unavailable or 2FA is not active',
      });
    }

    const plainSecret = this.totpService.decryptSecret(user.totp_secret_encrypted);
    let verifiedVia: 'TOTP' | 'RECOVERY_CODE' | null = null;
    let usedRecoveryCodeId: string | null = null;

    if (this.totpService.verifyTotpCode(plainSecret, dto.code)) {
      verifiedVia = 'TOTP';
    } else {
      const codeHash = this.totpService.hashRecoveryCode(dto.code);
      const matchingRecovery = await this.prisma.userRecoveryCode.findFirst({
        where: {
          tenant_id: user.tenant_id,
          user_id: user.id,
          code_hash: codeHash,
          used_at: null,
        },
      });
      if (matchingRecovery) {
        verifiedVia = 'RECOVERY_CODE';
        usedRecoveryCodeId = matchingRecovery.id;
      }
    }

    if (!verifiedVia) {
      await this.prisma.twoFactorChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      this.throttler.recordFailedAttempt(throttleKey);
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid authentication or recovery code',
      });
    }

    const now = new Date();
    const consumed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.twoFactorChallenge.updateMany({
        where: { id: challenge.id, used_at: null },
        data: { used_at: now },
      });
      if (updated.count === 0) {
        return false;
      }

      if (usedRecoveryCodeId) {
        await tx.userRecoveryCode.update({
          where: { id: usedRecoveryCodeId },
          data: { used_at: now },
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: user.tenant_id,
          user_id: user.id,
          action:
            verifiedVia === 'RECOVERY_CODE'
              ? 'TWO_FACTOR_RECOVERY_USED'
              : 'TWO_FACTOR_LOGIN',
          entity_type: 'User',
          entity_id: user.id,
          new_values: { method: verifiedVia },
          ip_address: (meta.ipAddress ?? ip)?.slice(0, 45) ?? null,
        },
      });

      return true;
    });

    if (!consumed) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: '2FA challenge has already been used',
      });
    }

    this.throttler.reset(throttleKey);
    return this.issueSessionForUser(user, { ...meta, ipAddress: meta.ipAddress ?? ip });
  }

  /**
   * Authenticates into the seeded demo shop without exposing credentials in client code.
   * Only active when ENABLE_DEMO_LOGIN=true.
   */
  async demoLogin(dto: DemoLoginDto, meta: SessionClientMeta = {}) {
    const enabled = (process.env.ENABLE_DEMO_LOGIN ?? env.ENABLE_DEMO_LOGIN) === 'true';
    if (!enabled) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Demo login is disabled in this environment',
      });
    }

    const roleEmailMap: Record<DemoLoginDto['role'], string> = {
      OWNER: 'demo-owner@dokandesk.test',
      MANAGER: 'demo-manager@dokandesk.test',
      CASHIER: 'cashier@demo-shop.test',
    };

    const user = await this.prisma.user.findFirst({
      where: {
        email: roleEmailMap[dto.role],
        tenant: { slug: 'demo-shop' },
      },
      include: {
        tenant: true,
        user_branches: {
          include: { branch: true },
        },
      },
    });

    if (!user || user.status !== 'ACTIVE' || user.tenant.status !== 'ACTIVE') {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Demo shop account not found. Run the demo seed script first.',
      });
    }

    return this.issueSessionForUser(user, meta);
  }

  private async issueSessionForUser(
    user: {
      id: string;
      tenant_id: string;
      email: string;
      name: string;
      role: string;
      is_super_admin: boolean;
      totp_enabled?: boolean;
      tenant: {
        id: string;
        name: string;
        slug: string;
        currency: string;
        vat_rate_percent: unknown;
        allow_negative_stock: boolean;
      };
      user_branches: Array<{
        branch_id: string;
        branch: {
          id: string;
          name: string;
          code: string;
          is_main: boolean;
        };
      }>;
    },
    meta: SessionClientMeta = {},
  ) {
    const defaultBranchId = user.user_branches[0]?.branch_id;
    const isSuperAdmin = this.isSuperAdmin(user.email, user.is_super_admin);

    const { rawToken, tokenHash, expiresAt } = this.tokenService.generateRefreshToken();
    const familyId = crypto.randomUUID();
    const session = this.prisma.userSession?.create
      ? await this.prisma.userSession.create({
          data: {
            tenant_id: user.tenant_id,
            user_id: user.id,
            family_id: familyId,
            device_name: deriveDeviceName(meta.userAgent, meta.deviceName),
            user_agent: meta.userAgent?.slice(0, 512) ?? null,
            ip_address: meta.ipAddress?.slice(0, 64) ?? null,
            expires_at: expiresAt,
          },
        })
      : null;

    const accessToken = this.tokenService.signAccessToken({
      sub: user.id,
      tenantId: user.tenant_id,
      role: user.role,
      email: user.email,
      name: user.name,
      branchId: defaultBranchId,
      superAdmin: isSuperAdmin,
      ...(session ? { sid: session.id } : {}),
    });

    await this.prisma.refreshToken.create({
      data: {
        tenant_id: user.tenant_id,
        user_id: user.id,
        ...(session ? { session_id: session.id, family_id: familyId } : {}),
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    return {
      requiresTwoFactor: false as const,
      sessionId: session?.id ?? null,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name,
        slug: user.tenant.slug,
        currency: user.tenant.currency,
        vatRatePercent: Number(user.tenant.vat_rate_percent),
        allowNegativeStock: user.tenant.allow_negative_stock,
      },
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isSuperAdmin,
        totpEnabled: Boolean(user.totp_enabled),
        totpEligible: isTotpEligibleRole(user.role),
        permissions: getRolePermissions(user.role as Role),
        branches: user.user_branches.map((ub) => ({
          id: ub.branch.id,
          name: ub.branch.name,
          code: ub.branch.code,
          isMain: ub.branch.is_main,
        })),
      },
      tokens: {
        accessToken,
        refreshToken: rawToken,
        tokenType: 'Bearer',
        expiresIn: 900,
      },
    };
  }

  /**
   * Refreshes access token with rotation and refresh-token reuse detection.
   * If a previously rotated refresh token is presented again, the entire token family/session is revoked.
   */
  async refreshToken(dto: RefreshTokenDto) {
    const tokenHash = this.tokenService.hashToken(dto.refreshToken);

    const storedToken = await this.prisma.refreshToken.findFirst({
      where: {
        token_hash: tokenHash,
      },
      include: {
        session: true,
        user: {
          include: {
            tenant: true,
            user_branches: true,
          },
        },
      },
    });

    if (!storedToken) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired refresh token',
      });
    }

    // Reuse detection: token was already rotated/used or explicitly revoked
    if (storedToken.revoked || storedToken.used_at != null) {
      const isReuseOfRotatedToken =
        storedToken.used_at != null || Boolean(storedToken.replaced_by_token_id);

      if (isReuseOfRotatedToken) {
        const now = new Date();
        if (storedToken.family_id && this.prisma.refreshToken.updateMany) {
          await this.prisma.refreshToken.updateMany({
            where: {
              tenant_id: storedToken.user.tenant_id,
              family_id: storedToken.family_id,
              revoked: false,
            },
            data: { revoked: true },
          });
        }
        if (storedToken.session_id && this.prisma.userSession?.updateMany) {
          await this.prisma.userSession.updateMany({
            where: {
              id: storedToken.session_id,
              tenant_id: storedToken.user.tenant_id,
              revoked_at: null,
            },
            data: {
              revoked_at: now,
              revoked_reason: 'REFRESH_TOKEN_REUSE_DETECTED',
            },
          });
        }
        if (this.prisma.auditLog?.create) {
          await this.prisma.auditLog.create({
            data: {
              tenant_id: storedToken.user.tenant_id,
              user_id: storedToken.user.id,
              action: 'REFRESH_TOKEN_REUSE_DETECTED',
              entity_type: 'UserSession',
              entity_id: storedToken.session_id ?? storedToken.id,
              new_values: {
                tokenId: storedToken.id,
                familyId: storedToken.family_id ?? null,
                sessionId: storedToken.session_id ?? null,
              },
            },
          });
        }
        this.logger.warn(
          `Refresh token reuse detected for user ${storedToken.user.id}; session revoked`,
          'AuthService',
        );
      }

      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: isReuseOfRotatedToken
          ? 'Refresh token reuse detected. Session has been revoked for security.'
          : 'Invalid or expired refresh token',
      });
    }

    if (
      storedToken.expires_at <= new Date() ||
      (storedToken.session &&
        (storedToken.session.revoked_at !== null ||
          storedToken.session.expires_at <= new Date())) ||
      storedToken.user.status !== 'ACTIVE' ||
      storedToken.user.tenant.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired refresh token',
      });
    }

    const newAccessToken = this.tokenService.signAccessToken({
      sub: storedToken.user.id,
      tenantId: storedToken.user.tenant_id,
      role: storedToken.user.role,
      email: storedToken.user.email,
      name: storedToken.user.name,
      branchId: storedToken.user.user_branches[0]?.branch_id,
      superAdmin: this.isSuperAdmin(storedToken.user.email, storedToken.user.is_super_admin),
      ...(storedToken.session_id ? { sid: storedToken.session_id } : {}),
    });

    const { rawToken, tokenHash: newHash, expiresAt } = this.tokenService.generateRefreshToken();
    const now = new Date();

    if (this.prisma.userSession && storedToken.session_id) {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.refreshToken.updateMany({
          where: { id: storedToken.id, revoked: false, used_at: null },
          data: { revoked: true, used_at: now },
        });
        if (claimed.count === 0) {
          // Concurrent reuse race! Revoke entire family
          if (storedToken.family_id) {
            await tx.refreshToken.updateMany({
              where: { family_id: storedToken.family_id },
              data: { revoked: true },
            });
          }
          await tx.userSession.updateMany({
            where: { id: storedToken.session_id!, revoked_at: null },
            data: { revoked_at: now, revoked_reason: 'REFRESH_TOKEN_REUSE_DETECTED' },
          });
          throw new UnauthorizedException({
            code: ApiErrorCode.UNAUTHORIZED,
            message: 'Refresh token reuse detected. Session has been revoked for security.',
          });
        }

        const created = await tx.refreshToken.create({
          data: {
            tenant_id: storedToken.user.tenant_id,
            user_id: storedToken.user.id,
            session_id: storedToken.session_id,
            family_id: storedToken.family_id,
            parent_token_id: storedToken.id,
            token_hash: newHash,
            expires_at: expiresAt,
          },
        });

        await tx.refreshToken.update({
          where: { id: storedToken.id },
          data: { replaced_by_token_id: created.id },
        });

        await tx.userSession.update({
          where: { id: storedToken.session_id! },
          data: {
            last_active_at: now,
            expires_at: expiresAt,
          },
        });
      });
    } else {
      await this.prisma.refreshToken.update({
        where: { id: storedToken.id },
        data: { revoked: true },
      });
      await this.prisma.refreshToken.create({
        data: {
          tenant_id: storedToken.user.tenant_id,
          user_id: storedToken.user.id,
          token_hash: newHash,
          expires_at: expiresAt,
        },
      });
    }

    return {
      accessToken: newAccessToken,
      refreshToken: rawToken,
      tokenType: 'Bearer',
      expiresIn: 900,
    };
  }

  /**
   * Revokes the provided refresh token and closes its session.
   */
  async logout(refreshToken?: string) {
    if (refreshToken) {
      const tokenHash = this.tokenService.hashToken(refreshToken);
      const token = await this.prisma.refreshToken.findFirst({
        where: { token_hash: tokenHash },
      });
      await this.prisma.refreshToken.updateMany({
        where: { token_hash: tokenHash },
        data: { revoked: true },
      });
      if (token?.session_id && this.prisma.userSession?.updateMany) {
        await this.prisma.userSession.updateMany({
          where: { id: token.session_id, revoked_at: null },
          data: { revoked_at: new Date(), revoked_reason: 'LOGOUT' },
        });
      }
    }
    return { success: true, message: 'Logged out successfully' };
  }

  // ================= 2FA MANAGEMENT =================

  async getTwoFactorStatus(userId: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
    });
    if (!user) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'User not found',
      });
    }

    const remainingRecoveryCodesCount = user.totp_enabled
      ? await this.prisma.userRecoveryCode.count({
          where: { tenant_id: tenantId, user_id: userId, used_at: null },
        })
      : 0;

    return {
      eligible: isTotpEligibleRole(user.role),
      enabled: user.totp_enabled,
      verifiedAt: user.totp_verified_at,
      remainingRecoveryCodesCount,
    };
  }

  async setupTwoFactor(userId: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
      include: { tenant: { select: { slug: true } } },
    });
    if (!user) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'User not found',
      });
    }

    if (!isTotpEligibleRole(user.role)) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'TOTP 2FA is restricted to Owner, Manager, and Accountant roles',
      });
    }

    const secret = this.totpService.generateSecret();
    const encryptedPending = this.totpService.encryptSecret(secret);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { totp_pending_secret_encrypted: encryptedPending },
    });

    const otpauthUri = this.totpService.buildOtpAuthUri({
      secret,
      email: user.email,
      tenantSlug: user.tenant.slug,
    });
    const qrSvg = this.totpService.renderOtpAuthQrSvg(otpauthUri);

    return {
      secret,
      otpauthUri,
      qrSvg,
    };
  }

  async verifyTwoFactorSetup(userId: string, tenantId: string, code: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
    });
    if (!user) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'User not found',
      });
    }
    if (!isTotpEligibleRole(user.role)) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'TOTP 2FA is restricted to Owner, Manager, and Accountant roles',
      });
    }
    if (!user.totp_pending_secret_encrypted) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'No pending 2FA setup found. Start setup first.',
      });
    }

    const pendingSecret = this.totpService.decryptSecret(user.totp_pending_secret_encrypted);
    if (!this.totpService.verifyTotpCode(pendingSecret, code)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid 6-digit TOTP verification code',
      });
    }

    const recoveryCodes = this.totpService.generateRecoveryCodes(8);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.userRecoveryCode.deleteMany({
        where: { tenant_id: tenantId, user_id: user.id },
      });

      await tx.userRecoveryCode.createMany({
        data: recoveryCodes.map((rc) => ({
          tenant_id: tenantId,
          user_id: user.id,
          code_hash: this.totpService.hashRecoveryCode(rc),
        })),
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          totp_enabled: true,
          totp_secret_encrypted: user.totp_pending_secret_encrypted,
          totp_pending_secret_encrypted: null,
          totp_verified_at: now,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.id,
          action: 'TWO_FACTOR_ENABLED',
          entity_type: 'User',
          entity_id: user.id,
          old_values: { totpEnabled: user.totp_enabled },
          new_values: { totpEnabled: true, recoveryCodesGenerated: recoveryCodes.length },
        },
      });
    });

    return {
      enabled: true,
      verifiedAt: now,
      recoveryCodes,
    };
  }

  async regenerateRecoveryCodes(userId: string, tenantId: string, code: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
    });
    if (!user || !user.totp_enabled || !user.totp_secret_encrypted) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'TOTP 2FA is not enabled for this account',
      });
    }

    const plainSecret = this.totpService.decryptSecret(user.totp_secret_encrypted);
    if (!this.totpService.verifyTotpCode(plainSecret, code)) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid TOTP verification code',
      });
    }

    const recoveryCodes = this.totpService.generateRecoveryCodes(8);

    await this.prisma.$transaction(async (tx) => {
      await tx.userRecoveryCode.deleteMany({
        where: { tenant_id: tenantId, user_id: user.id },
      });
      await tx.userRecoveryCode.createMany({
        data: recoveryCodes.map((rc) => ({
          tenant_id: tenantId,
          user_id: user.id,
          code_hash: this.totpService.hashRecoveryCode(rc),
        })),
      });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.id,
          action: 'TWO_FACTOR_RECOVERY_REGENERATED',
          entity_type: 'User',
          entity_id: user.id,
          new_values: { recoveryCodesGenerated: recoveryCodes.length },
        },
      });
    });

    return { recoveryCodes };
  }

  async disableTwoFactor(userId: string, tenantId: string, dto: DisableTwoFactorInput) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
    });
    if (!user || !user.totp_enabled || !user.totp_secret_encrypted) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'TOTP 2FA is not enabled for this account',
      });
    }

    const passwordValid = await argon2.verify(user.password_hash, dto.password);
    if (!passwordValid) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid password',
      });
    }

    const plainSecret = this.totpService.decryptSecret(user.totp_secret_encrypted);
    let codeValid = this.totpService.verifyTotpCode(plainSecret, dto.code);
    if (!codeValid) {
      const hash = this.totpService.hashRecoveryCode(dto.code);
      const recovery = await this.prisma.userRecoveryCode.findFirst({
        where: { tenant_id: tenantId, user_id: user.id, code_hash: hash, used_at: null },
      });
      codeValid = Boolean(recovery);
    }

    if (!codeValid) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid 2FA or recovery code',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          totp_enabled: false,
          totp_secret_encrypted: null,
          totp_pending_secret_encrypted: null,
          totp_verified_at: null,
        },
      });
      await tx.userRecoveryCode.deleteMany({
        where: { tenant_id: tenantId, user_id: user.id },
      });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.id,
          action: 'TWO_FACTOR_DISABLED',
          entity_type: 'User',
          entity_id: user.id,
          old_values: { totpEnabled: true },
          new_values: { totpEnabled: false },
        },
      });
    });

    return { enabled: false };
  }

  // ================= SESSION MANAGEMENT =================

  async listSessions(userId: string, tenantId: string, currentSessionId?: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: {
        tenant_id: tenantId,
        user_id: userId,
      },
      orderBy: { last_active_at: 'desc' },
      take: 50,
    });

    const now = new Date();
    return sessions.map((s) => ({
      id: s.id,
      deviceName: s.device_name || 'Unknown Device',
      userAgent: s.user_agent,
      ipAddress: s.ip_address,
      lastActiveAt: s.last_active_at,
      expiresAt: s.expires_at,
      revokedAt: s.revoked_at,
      revokedReason: s.revoked_reason,
      createdAt: s.created_at,
      isActive: s.revoked_at === null && s.expires_at > now,
      isCurrent: Boolean(currentSessionId && s.id === currentSessionId),
    }));
  }

  async revokeSession(
    userId: string,
    tenantId: string,
    sessionId: string,
    currentSessionId?: string,
  ) {
    const session = await this.prisma.userSession.findFirst({
      where: { id: sessionId, tenant_id: tenantId, user_id: userId },
    });
    if (!session) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Session not found',
      });
    }

    const now = new Date();
    const reason = sessionId === currentSessionId ? 'LOGOUT' : 'REMOTE_LOGOUT';

    await this.prisma.$transaction(async (tx) => {
      await tx.userSession.updateMany({
        where: { id: sessionId, tenant_id: tenantId, user_id: userId, revoked_at: null },
        data: { revoked_at: now, revoked_reason: reason },
      });
      await tx.refreshToken.updateMany({
        where: { session_id: sessionId, tenant_id: tenantId, revoked: false },
        data: { revoked: true },
      });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'SESSION_REVOKED',
          entity_type: 'UserSession',
          entity_id: sessionId,
          new_values: { reason, deviceName: session.device_name },
        },
      });
    });

    return { success: true, sessionId, revokedReason: reason };
  }

  async revokeOtherSessions(userId: string, tenantId: string, currentSessionId?: string) {
    const now = new Date();
    const whereSession = {
      tenant_id: tenantId,
      user_id: userId,
      revoked_at: null,
      ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
    };

    const result = await this.prisma.$transaction(async (tx) => {
      const targets = await tx.userSession.findMany({
        where: whereSession,
        select: { id: true },
      });
      const ids = targets.map((t) => t.id);
      if (ids.length === 0) {
        return 0;
      }

      await tx.userSession.updateMany({
        where: { id: { in: ids }, tenant_id: tenantId },
        data: { revoked_at: now, revoked_reason: 'REVOKE_OTHER_SESSIONS' },
      });
      await tx.refreshToken.updateMany({
        where: { session_id: { in: ids }, tenant_id: tenantId, revoked: false },
        data: { revoked: true },
      });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'SESSIONS_REVOKED_OTHERS',
          entity_type: 'User',
          entity_id: userId,
          new_values: { revokedCount: ids.length },
        },
      });
      return ids.length;
    });

    return { success: true, revokedCount: result };
  }

  /**
   * Generates a password reset token (mock email).
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.prisma.user.findFirst({
      where: {
        email: dto.email,
        ...(dto.tenantSlug ? { tenant: { slug: dto.tenantSlug } } : {}),
      },
    });

    if (!user) {
      return { success: true, message: 'If an account exists, a reset link has been dispatched.' };
    }

    const { rawToken, tokenHash, expiresAt } = this.tokenService.generatePasswordResetToken();

    await this.prisma.passwordResetToken.create({
      data: {
        tenant_id: user.tenant_id,
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
      },
    });

    this.logger.log(`Password reset requested for ${user.email}`, 'AuthService');

    return {
      success: true,
      message: 'If an account exists, a reset link has been dispatched.',
      ...(process.env.NODE_ENV !== 'production' ? { debugToken: rawToken } : {}),
    };
  }

  /**
   * Resets password using the reset token.
   */
  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.tokenService.hashToken(dto.token);

    const resetToken = await this.prisma.passwordResetToken.findFirst({
      where: {
        token_hash: tokenHash,
        used: false,
        expires_at: { gt: new Date() },
      },
      include: { user: true },
    });

    if (!resetToken) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid or expired password reset token',
      });
    }

    const newPasswordHash = await argon2.hash(dto.newPassword);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: resetToken.user_id },
        data: { password_hash: newPasswordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { used: true },
      }),
      this.prisma.refreshToken.updateMany({
        where: { user_id: resetToken.user_id },
        data: { revoked: true },
      }),
      ...(this.prisma.userSession?.updateMany
        ? [
            this.prisma.userSession.updateMany({
              where: { user_id: resetToken.user_id, revoked_at: null },
              data: { revoked_at: now, revoked_reason: 'PASSWORD_RESET' },
            }),
          ]
        : []),
    ]);

    return { success: true, message: 'Password has been reset successfully' };
  }

  /**
   * Returns current authenticated user profile, permissions, and tenant details.
   */
  async getMe(userId: string, tenantId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenant_id: tenantId },
      include: {
        tenant: {
          include: {
            plan: true,
          },
        },
        user_branches: {
          include: { branch: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'User profile not found',
      });
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      status: user.status,
      isSuperAdmin: this.isSuperAdmin(user.email, user.is_super_admin),
      totpEnabled: Boolean(user.totp_enabled),
      totpEligible: isTotpEligibleRole(user.role),
      permissions: getRolePermissions(user.role as Role),
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name,
        slug: user.tenant.slug,
        status: user.tenant.status,
        currency: user.tenant.currency,
        vatRatePercent: Number(user.tenant.vat_rate_percent),
        allowNegativeStock: user.tenant.allow_negative_stock,
        plan: user.tenant.plan
          ? {
              id: user.tenant.plan.id,
              code: user.tenant.plan.code,
              name: user.tenant.plan.name,
              maxBranches: user.tenant.plan.max_branches,
              maxUsers: user.tenant.plan.max_users,
              maxProducts: user.tenant.plan.max_products,
              features: user.tenant.plan.features,
            }
          : null,
      },
      branches: user.user_branches.map((ub) => ({
        id: ub.branch.id,
        name: ub.branch.name,
        code: ub.branch.code,
        isMain: ub.branch.is_main,
      })),
    };
  }
}
