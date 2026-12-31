import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  generatePublicTokenId,
  signPublicLinkToken,
  verifyPublicLinkToken,
} from './public-link-token.js';

describe('public-link-token', () => {
  const originalSecret = process.env.JWT_ACCESS_SECRET;

  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = 'test_access_secret_min_32_characters_long_for_test';
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = originalSecret;
    }
  });

  it('signs and verifies a valid receipt token', () => {
    const tokenId = generatePublicTokenId();
    const expiresAt = new Date(Date.now() + 60_000);
    const token = signPublicLinkToken({ type: 'RECEIPT', tokenId, expiresAt });

    const verified = verifyPublicLinkToken(token, 'RECEIPT');
    expect(verified).not.toBeNull();
    expect(verified?.tokenId).toBe(tokenId);
    expect(verified?.type).toBe('RECEIPT');
  });

  it('rejects tampered tokens, wrong link type, and expired tokens', () => {
    const tokenId = generatePublicTokenId();
    const expiresAt = new Date(Date.now() + 60_000);
    const token = signPublicLinkToken({ type: 'RECEIPT', tokenId, expiresAt });

    expect(verifyPublicLinkToken(token, 'STATEMENT')).toBeNull();

    const tampered = `${token.slice(0, -2)}aa`;
    expect(verifyPublicLinkToken(tampered, 'RECEIPT')).toBeNull();

    const expiredToken = signPublicLinkToken({
      type: 'RECEIPT',
      tokenId,
      expiresAt: new Date(Date.now() - 10_000),
    });
    expect(verifyPublicLinkToken(expiredToken, 'RECEIPT')).toBeNull();
  });

  it('throws when JWT_ACCESS_SECRET is missing', () => {
    delete process.env.JWT_ACCESS_SECRET;
    expect(() =>
      signPublicLinkToken({
        type: 'RECEIPT',
        tokenId: 'abc12345',
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });
});
