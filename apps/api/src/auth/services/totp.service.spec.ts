import { describe, it, expect, beforeEach } from 'vitest';
import { TotpService } from './totp.service.js';

describe('TotpService', () => {
  let totp: TotpService;

  beforeEach(() => {
    process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_min_32_characters_long_for_test';
    totp = new TotpService();
  });

  it('encrypts and decrypts TOTP secret with AES-256-GCM', () => {
    const secret = totp.generateSecret();
    const encrypted = totp.encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(totp.decryptSecret(encrypted)).toBe(secret);
  });

  it('verifies generated TOTP codes within window and rejects invalid codes', () => {
    const secret = totp.generateSecret();
    const now = Date.now();
    const code = totp.generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(totp.verifyTotpCode(secret, code, 1, now)).toBe(true);
    expect(totp.verifyTotpCode(secret, code, 1, now + 30_000)).toBe(true);
    expect(totp.verifyTotpCode(secret, '000000', 0, now)).toBe(
      code === '000000',
    );
    expect(totp.verifyTotpCode(secret, 'abcdef', 1, now)).toBe(false);
  });

  it('generates formatted recovery codes and hashes them consistently', () => {
    const codes = totp.generateRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    for (const c of codes) {
      expect(c).toMatch(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
    }
    const h1 = totp.hashRecoveryCode(codes[0]);
    const h2 = totp.hashRecoveryCode(codes[0].toLowerCase().replace('-', ''));
    expect(h1).toBe(h2);
  });
});
