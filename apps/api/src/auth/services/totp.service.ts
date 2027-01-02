import { Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import { generateQrSvg } from '@dokandesk/shared';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

@Injectable()
export class TotpService {
  private getEncryptionKey(): Buffer {
    const rawKey = process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_REFRESH_SECRET;
    if (!rawKey || rawKey.length < 32) {
      throw new Error(
        'TOTP_ENCRYPTION_KEY or JWT_REFRESH_SECRET (min 32 chars) must be configured',
      );
    }
    return crypto.createHmac('sha256', rawKey).update('dokandesk-totp-aes256gcm-v1').digest();
  }

  private getRecoveryHmacKey(): Buffer {
    const rawKey = process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_REFRESH_SECRET;
    if (!rawKey || rawKey.length < 32) {
      throw new Error(
        'TOTP_ENCRYPTION_KEY or JWT_REFRESH_SECRET (min 32 chars) must be configured',
      );
    }
    return crypto.createHmac('sha256', rawKey).update('dokandesk-recovery-code-v1').digest();
  }

  generateSecret(byteLength = 20): string {
    const bytes = crypto.randomBytes(byteLength);
    return this.encodeBase32(bytes);
  }

  encodeBase32(buffer: Buffer): string {
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buffer) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  decodeBase32(input: string): Buffer {
    const cleaned = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];

    for (const char of cleaned) {
      const idx = BASE32_ALPHABET.indexOf(char);
      if (idx === -1) {
        throw new Error('Invalid Base32 TOTP secret');
      }
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return Buffer.from(bytes);
  }

  generateTotpCode(secret: string, timestampMs = Date.now()): string {
    const counter = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
    return this.generateHotp(secret, counter);
  }

  private generateHotp(secret: string, counter: number): string {
    const key = this.decodeBase32(secret);
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));
    const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
  }

  verifyTotpCode(secret: string, code: string, window = 1, timestampMs = Date.now()): boolean {
    const normalized = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(normalized)) {
      return false;
    }

    const currentCounter = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
    const codeBuf = Buffer.from(normalized, 'utf8');

    for (let offset = -window; offset <= window; offset++) {
      const candidate = this.generateHotp(secret, currentCounter + offset);
      const candidateBuf = Buffer.from(candidate, 'utf8');
      if (
        candidateBuf.length === codeBuf.length &&
        crypto.timingSafeEqual(candidateBuf, codeBuf)
      ) {
        return true;
      }
    }
    return false;
  }

  encryptSecret(plainSecret: string): string {
    const key = this.getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decryptSecret(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Unsupported encrypted TOTP secret format');
    }
    const [, ivHex, tagHex, cipherHex] = parts;
    const key = this.getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  buildOtpAuthUri(params: { secret: string; email: string; tenantSlug?: string }): string {
    const issuer = 'DokanDesk';
    const label = params.tenantSlug
      ? `${issuer}:${params.email} (${params.tenantSlug})`
      : `${issuer}:${params.email}`;
    const query = new URLSearchParams({
      secret: params.secret,
      issuer,
      algorithm: 'SHA1',
      digits: String(TOTP_DIGITS),
      period: String(TOTP_STEP_SECONDS),
    });
    return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
  }

  renderOtpAuthQrSvg(otpauthUri: string): string {
    return generateQrSvg(otpauthUri, { size: 180, margin: 2 });
  }

  generateRecoveryCodes(count = 8): string[] {
    const codes: string[] = [];
    for (let i = 0; i < count; i++) {
      const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
      codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}`);
    }
    return codes;
  }

  normalizeRecoveryCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  hashRecoveryCode(code: string): string {
    const normalized = this.normalizeRecoveryCode(code);
    return crypto
      .createHmac('sha256', this.getRecoveryHmacKey())
      .update(normalized)
      .digest('hex');
  }
}
