import { describe, it, expect, beforeAll } from 'vitest';
import {
  buildSignedWebhookHeaders,
  decryptWebhookSecret,
  generateApiKeyPair,
  generateWebhookSecret,
  isApiKeyFormatValid,
  verifyApiKeyHash,
  verifyWebhookSignature,
} from './integrations.crypto.js';

describe('Integrations Crypto Helpers', () => {
  beforeAll(() => {
    process.env.JWT_ACCESS_SECRET =
      process.env.JWT_ACCESS_SECRET || 'test-secret-not-real-at-least-32-characters-long';
  });

  it('generates API keys with visible prefix and verifies SHA-256 hash without storing raw key', () => {
    const pair = generateApiKeyPair();
    expect(isApiKeyFormatValid(pair.rawKey)).toBe(true);
    expect(pair.rawKey.startsWith(pair.keyPrefix)).toBe(true);
    expect(pair.keyHash).toHaveLength(64);
    expect(pair.keyHash).not.toContain(pair.rawKey);

    expect(verifyApiKeyHash(pair.rawKey, pair.keyHash)).toBe(true);
    expect(verifyApiKeyHash(`${pair.rawKey}x`, pair.keyHash)).toBe(false);
  });

  it('encrypts and decrypts webhook secrets using AES-256-GCM', () => {
    const generated = generateWebhookSecret();
    expect(generated.rawSecret.startsWith('whsec_')).toBe(true);
    expect(generated.encryptedSecret.startsWith('v1.')).toBe(true);
    expect(generated.encryptedSecret).not.toContain(generated.rawSecret);

    const decrypted = decryptWebhookSecret(generated.encryptedSecret);
    expect(decrypted).toBe(generated.rawSecret);
  });

  it('signs and verifies HMAC-SHA256 webhook payloads with replay tolerance', () => {
    const generated = generateWebhookSecret();
    const rawBody = JSON.stringify({ event: 'sale.created', totalPaisa: 15000 });
    const nowSec = 1_750_000_000;

    const headers = buildSignedWebhookHeaders({
      secret: generated.rawSecret,
      eventType: 'sale.created',
      eventId: 'evt-123',
      deliveryId: 'del-456',
      rawBody,
      timestampSec: nowSec,
    });

    expect(
      verifyWebhookSignature({
        secret: generated.rawSecret,
        signatureHeader: headers['X-DokanDesk-Signature'],
        rawBody,
        nowSec: nowSec + 10,
      }),
    ).toBe(true);

    // Tampered body rejected
    expect(
      verifyWebhookSignature({
        secret: generated.rawSecret,
        signatureHeader: headers['X-DokanDesk-Signature'],
        rawBody: `${rawBody} `,
        nowSec: nowSec + 10,
      }),
    ).toBe(false);

    // Expired timestamp outside tolerance rejected
    expect(
      verifyWebhookSignature({
        secret: generated.rawSecret,
        signatureHeader: headers['X-DokanDesk-Signature'],
        rawBody,
        toleranceSec: 300,
        nowSec: nowSec + 301,
      }),
    ).toBe(false);
  });
});
