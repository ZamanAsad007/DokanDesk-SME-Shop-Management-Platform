import {
  Controller,
  Post,
  Get,
  Delete,
  Param,
  Body,
  Req,
  HttpCode,
  HttpStatus,
  UseGuards,
  Inject,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AUTH_THROTTLE_LIMIT, AUTH_THROTTLE_TTL_MS } from '../common/security/security.config.js';
import { AuthService, type SessionClientMeta } from './auth.service.js';
import { registerShopSchema } from './dto/register-shop.dto.js';
import type { RegisterShopDto } from './dto/register-shop.dto.js';
import { loginSchema } from './dto/login.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import { demoLoginSchema } from './dto/demo-login.dto.js';
import type { DemoLoginDto } from './dto/demo-login.dto.js';
import { refreshTokenSchema } from './dto/refresh-token.dto.js';
import type { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { forgotPasswordSchema, resetPasswordSchema } from './dto/password-reset.dto.js';
import type { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto.js';
import {
  disableTwoFactorSchema,
  verifyTotpCodeSchema,
  verifyTwoFactorLoginSchema,
  type DisableTwoFactorInput,
  type VerifyTotpCodeInput,
  type VerifyTwoFactorLoginInput,
} from '@dokandesk/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import type { AuthTokenPayload } from './services/token.service.js';

function extractClientMeta(req: Request): SessionClientMeta {
  const ipAddress = req.ip || req.socket.remoteAddress || 'unknown';
  const userAgent =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
  const deviceName =
    typeof req.headers['x-device-name'] === 'string' ? req.headers['x-device-name'] : undefined;
  return { ipAddress, userAgent, deviceName };
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @ApiOperation({ summary: 'Register a new shop, default branch, and owner user' })
  @ApiResponse({ status: 201, description: 'Shop and owner registered successfully' })
  @ApiResponse({ status: 409, description: 'Shop slug or email already in use' })
  async register(
    @Body(new ZodValidationPipe(registerShopSchema)) dto: RegisterShopDto,
    @Req() req: Request,
  ) {
    return this.authService.registerShop(dto, extractClientMeta(req));
  }

  @Post('login')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate user with credentials and optional tenant slug' })
  @ApiResponse({ status: 200, description: 'Authentication successful or 2FA challenge issued' })
  @ApiResponse({ status: 401, description: 'Invalid credentials or tenant' })
  @ApiResponse({ status: 429, description: 'Too many failed login attempts' })
  async login(@Body(new ZodValidationPipe(loginSchema)) dto: LoginDto, @Req() req: Request) {
    const meta = extractClientMeta(req);
    return this.authService.login(dto, meta.ipAddress || 'unknown', meta);
  }

  @Post('2fa/verify-login')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete login by verifying TOTP or recovery code' })
  @ApiResponse({ status: 200, description: '2FA verified and tokens issued' })
  @ApiResponse({ status: 401, description: 'Invalid challenge or verification code' })
  async verifyTwoFactorLogin(
    @Body(new ZodValidationPipe(verifyTwoFactorLoginSchema)) dto: VerifyTwoFactorLoginInput,
    @Req() req: Request,
  ) {
    const meta = extractClientMeta(req);
    return this.authService.verifyTwoFactorLogin(dto, meta.ipAddress || 'unknown', meta);
  }

  @Post('demo-login')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in as a demo shop role (only active when ENABLE_DEMO_LOGIN=true)',
  })
  @ApiResponse({ status: 200, description: 'Demo authentication successful' })
  @ApiResponse({ status: 403, description: 'Demo login is disabled' })
  async demoLogin(@Body(new ZodValidationPipe(demoLoginSchema)) dto: DemoLoginDto, @Req() req: Request) {
    return this.authService.demoLogin(dto, extractClientMeta(req));
  }

  @Post('refresh')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate and exchange a refresh token for new access and refresh tokens',
  })
  @ApiResponse({ status: 200, description: 'Tokens refreshed successfully' })
  @ApiResponse({ status: 401, description: 'Invalid, expired, or reused refresh token' })
  async refresh(@Body(new ZodValidationPipe(refreshTokenSchema)) dto: RefreshTokenDto) {
    return this.authService.refreshToken(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke refresh token and end session' })
  @ApiResponse({ status: 200, description: 'Logged out successfully' })
  async logout(@Body() body?: { refreshToken?: string }) {
    return this.authService.logout(body?.refreshToken);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Get current authenticated user profile, permissions, and tenant details',
  })
  @ApiResponse({ status: 200, description: 'User profile retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getMe(@CurrentUser() user: AuthTokenPayload) {
    return this.authService.getMe(user.sub, user.tenantId);
  }

  // ================= TOTP 2FA SETTINGS =================

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Get TOTP 2FA enrollment status and remaining recovery codes' })
  async getTwoFactorStatus(@CurrentUser() user: AuthTokenPayload) {
    return this.authService.getTwoFactorStatus(user.sub, user.tenantId);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate pending TOTP secret and QR SVG for Owner/Manager/Accountant' })
  async setupTwoFactor(@CurrentUser() user: AuthTokenPayload) {
    return this.authService.setupTwoFactor(user.sub, user.tenantId);
  }

  @Post('2fa/verify-setup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify TOTP code to enable 2FA and return one-time recovery codes' })
  async verifyTwoFactorSetup(
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(verifyTotpCodeSchema)) dto: VerifyTotpCodeInput,
  ) {
    return this.authService.verifyTwoFactorSetup(user.sub, user.tenantId, dto.code);
  }

  @Post('2fa/recovery-codes/regenerate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Regenerate single-use 2FA recovery codes (shown once)' })
  async regenerateRecoveryCodes(
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(verifyTotpCodeSchema)) dto: VerifyTotpCodeInput,
  ) {
    return this.authService.regenerateRecoveryCodes(user.sub, user.tenantId, dto.code);
  }

  @Post('2fa/disable')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Disable TOTP 2FA (requires password and valid 2FA/recovery code)' })
  async disableTwoFactor(
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(disableTwoFactorSchema)) dto: DisableTwoFactorInput,
  ) {
    return this.authService.disableTwoFactor(user.sub, user.tenantId, dto);
  }

  // ================= ACTIVE SESSIONS =================

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'List active and recent login sessions for the current user' })
  async listSessions(@CurrentUser() user: AuthTokenPayload) {
    return this.authService.listSessions(user.sub, user.tenantId, user.sid);
  }

  @Post('sessions/revoke-others')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remotely log out all other sessions except the current one' })
  async revokeOtherSessions(@CurrentUser() user: AuthTokenPayload) {
    return this.authService.revokeOtherSessions(user.sub, user.tenantId, user.sid);
  }

  @Delete('sessions/:sessionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({ summary: 'Remotely log out a specific session' })
  async revokeSession(
    @CurrentUser() user: AuthTokenPayload,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ) {
    return this.authService.revokeSession(user.sub, user.tenantId, sessionId, user.sid);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset token (mock email dispatch)' })
  @ApiResponse({ status: 200, description: 'Password reset request accepted' })
  async forgotPassword(@Body(new ZodValidationPipe(forgotPasswordSchema)) dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: AUTH_THROTTLE_LIMIT, ttl: AUTH_THROTTLE_TTL_MS } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password using token' })
  @ApiResponse({ status: 200, description: 'Password reset successfully' })
  @ApiResponse({ status: 400, description: 'Invalid or expired reset token' })
  async resetPassword(@Body(new ZodValidationPipe(resetPasswordSchema)) dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }
}
