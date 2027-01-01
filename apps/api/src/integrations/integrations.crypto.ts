import crypto from 'node:crypto';
import {
  buildWebhookSignatureHeader,
  parseWebhookSignatureHeader,
} from '@dokandesk/shared';

const API_KEY_ENV_PREFIX = 'ddk_live_';
const WEBHOOK_SECRET_PREFIX = 'whsec_';
const ENC_VERSION = 'v1';

function getWebhookEncryptionKey(): Buffer {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_ACCESS_SECRET must be configured to encrypt/decrypt webhook secrets');
  }
  return crypto.createHmac('sha256', secret).update('dokandesk-webhook-secret-enc-v1').digest();
}

export interface GeneratedApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generateApiKeyPair(): GeneratedApiKey {
  const prefixId = crypto.randomBytes(4).toString('hex');
  const secretPart = crypto.randomBytes(24).toString('hex');
  const keyPrefix = `${API_KEY_ENV_PREFIX}${prefixId}`;
  const rawKey = `${keyPrefix}_${secretPart}`;
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function verifyApiKeyHash(rawKey: string, storedHash: string): boolean {
  if (!rawKey || !storedHash || !/^[a-f0-9]{64}$/i.test(storedHash)) {
    return false;
  }
  const computed = hashApiKey(rawKey);
  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isApiKeyFormatValid(rawKey: string): boolean {
  return /^ddk_live_[a-f0-9]{8}_[a-f0-9]{48}$/.test(rawKey);
}

export interface GeneratedWebhookSecret {
  rawSecret: string;
  secretPrefix: string;
  encryptedSecret: string;
}

export function generateWebhookSecret(): GeneratedWebhookSecret {
  const randomHex = crypto.randomBytes(24).toString('hex');
  const rawSecret = `${WEBHOOK_SECRET_PREFIX}${randomHex}`;
  const secretPrefix = rawSecret.slice(0, 14);
  const encryptedSecret = encryptWebhookSecret(rawSecret);
  return { rawSecret, secretPrefix, encryptedSecret };
}

export function encryptWebhookSecret(plaintext: string): string {
  const key = getWebhookEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_VERSION}.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptWebhookSecret(encrypted: string): string {
  const parts = encrypted.split('.');
  if (parts.length !== 4 || parts[0] !== ENC_VERSION) {
    throw new Error('Unsupported encrypted webhook secret format');
  }
  const [, ivB64, tagB64, cipherB64] = parts;
  const key = getWebhookEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function signWebhookPayload(secret: string, timestampSec: number, rawBody: string): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
}

export function buildSignedWebhookHeaders(input: {
  secret: string;
  eventType: string;
  eventId: string;
  deliveryId: string;
  rawBody: string;
  timestampSec?: number;
}): Record<string, string> {
  const timestampSec = input.timestampSec ?? Math.floor(Date.now() / 1000);
  const sigHex = signWebhookPayload(input.secret, timestampSec, input.rawBody);
  return {
    'Content-Type': 'application/json',
    'User-Agent': 'DokanDesk-Webhooks/1.0',
    'X-DokanDesk-Event': input.eventType,
    'X-DokanDesk-Event-Id': input.eventId,
    'X-DokanDesk-Delivery-Id': input.deliveryId,
    'X-DokanDesk-Timestamp': String(timestampSec),
    'X-DokanDesk-Signature': buildWebhookSignatureHeader(timestampSec, sigHex),
  };
}

export function verifyWebhookSignature(input: {
  secret: string;
  signatureHeader: string | undefined;
  rawBody: string;
  toleranceSec?: number;
  nowSec?: number;
}): boolean {
  const parsed = parseWebhookSignatureHeader(input.signatureHeader);
  if (!parsed) return false;

  const toleranceSec = input.toleranceSec ?? 300;
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - parsed.timestampSec) > toleranceSec) {
    return false;
  }

  const expectedHex = signWebhookPayload(input.secret, parsed.timestampSec, input.rawBody);
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return parsed.signatures.some((sig) => {
    const providedBuf = Buffer.from(sig, 'hex');
    if (providedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  });
}
