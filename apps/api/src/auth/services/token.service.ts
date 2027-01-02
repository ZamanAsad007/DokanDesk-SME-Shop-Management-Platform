import { Injectable, UnauthorizedException } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { ApiErrorCode } from '@dokandesk/shared';

export interface AuthTokenPayload {
  sub: string;
  tenantId: string;
  role: string;
  email: string;
  name: string;
  branchId?: string;
  superAdmin?: boolean;
  sid?: string;
  tokenType?: 'access' | '2fa_challenge';
}

export interface TwoFactorChallengePayload {
  sub: string;
  tenantId: string;
  challengeId: string;
  tokenType: '2fa_challenge';
}

@Injectable()
export class TokenService {
  private get accessSecret(): string {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) {
      throw new Error('JWT_ACCESS_SECRET is not configured');
    }
    return secret;
  }

  private get refreshSecret(): string {
    const secret = process.env.JWT_REFRESH_SECRET;
    if (!secret) {
      throw new Error('JWT_REFRESH_SECRET is not configured');
    }
    return secret;
  }

  private get accessExpiresIn(): string {
    return process.env.JWT_ACCESS_EXPIRES_IN || '15m';
  }

  signAccessToken(payload: AuthTokenPayload): string {
    return jwt.sign(
      { ...payload, tokenType: 'access' as const },
      this.accessSecret,
      {
        expiresIn: this.accessExpiresIn as any,
      },
    );
  }

  verifyAccessToken(token: string): AuthTokenPayload {
    try {
      const decoded = jwt.verify(token, this.accessSecret) as AuthTokenPayload;
      if (decoded.tokenType === '2fa_challenge') {
        throw new Error('Challenge token cannot be used as access token');
      }
      return decoded;
    } catch {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired access token',
      });
    }
  }

  signTwoFactorChallengeToken(payload: {
    sub: string;
    tenantId: string;
    challengeId: string;
  }): string {
    return jwt.sign(
      {
        ...payload,
        tokenType: '2fa_challenge' as const,
      },
      this.refreshSecret,
      { expiresIn: '5m' },
    );
  }

  verifyTwoFactorChallengeToken(token: string): TwoFactorChallengePayload {
    try {
      const decoded = jwt.verify(token, this.refreshSecret) as TwoFactorChallengePayload;
      if (decoded.tokenType !== '2fa_challenge' || !decoded.challengeId || !decoded.sub) {
        throw new Error('Invalid 2FA challenge token');
      }
      return decoded;
    } catch {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired 2FA challenge token',
      });
    }
  }

  generateRefreshToken(): { rawToken: string; tokenHash: string; expiresAt: Date } {
    const rawToken = crypto.randomBytes(40).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    // Default 7 days expiry
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    return { rawToken, tokenHash, expiresAt };
  }

  generatePasswordResetToken(): { rawToken: string; tokenHash: string; expiresAt: Date } {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    // 1 hour expiry
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    return { rawToken, tokenHash, expiresAt };
  }

  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }
}
