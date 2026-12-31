import crypto from 'node:crypto';

export type PublicLinkType = 'RECEIPT' | 'STATEMENT';

const TYPE_CODES: Record<PublicLinkType, string> = {
  RECEIPT: 'r',
  STATEMENT: 's',
};

const CODE_TO_TYPE: Record<string, PublicLinkType> = {
  r: 'RECEIPT',
  s: 'STATEMENT',
};

const TOKEN_VERSION = 'v1';

function getDerivedSigningKey(): Buffer {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_ACCESS_SECRET must be configured to sign public links');
  }
  return crypto.createHmac('sha256', secret).update('dokandesk-public-link-v1').digest();
}

export function generatePublicTokenId(): string {
  return crypto.randomBytes(12).toString('base64url');
}

function computeSignature(typeCode: string, tokenId: string, expSec: number): string {
  const key = getDerivedSigningKey();
  const payload = `${TOKEN_VERSION}.${typeCode}.${tokenId}.${expSec}`;
  return crypto.createHmac('sha256', key).update(payload).digest().subarray(0, 24).toString('base64url');
}

export function signPublicLinkToken(input: {
  type: PublicLinkType;
  tokenId: string;
  expiresAt: Date;
}): string {
  const typeCode = TYPE_CODES[input.type];
  const expSec = Math.floor(input.expiresAt.getTime() / 1000);
  const expBase36 = expSec.toString(36);
  const sig = computeSignature(typeCode, input.tokenId, expSec);
  return `${TOKEN_VERSION}.${typeCode}.${input.tokenId}.${expBase36}.${sig}`;
}

export interface VerifiedPublicLinkToken {
  type: PublicLinkType;
  tokenId: string;
  expiresAt: Date;
}

export function verifyPublicLinkToken(
  token: string,
  expectedType: PublicLinkType,
  now = new Date(),
): VerifiedPublicLinkToken | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 5) return null;

  const [version, typeCode, tokenId, expBase36, providedSig] = parts;
  if (version !== TOKEN_VERSION) return null;

  const actualType = CODE_TO_TYPE[typeCode];
  if (!actualType || actualType !== expectedType) return null;

  if (!/^[A-Za-z0-9_-]{8,64}$/.test(tokenId)) return null;
  if (!/^[0-9a-z]+$/.test(expBase36)) return null;

  const expSec = Number.parseInt(expBase36, 36);
  if (!Number.isFinite(expSec) || expSec <= 0) return null;

  const expectedSig = computeSignature(typeCode, tokenId, expSec);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  const nowSec = Math.floor(now.getTime() / 1000);
  if (nowSec > expSec) {
    return null;
  }

  return {
    type: actualType,
    tokenId,
    expiresAt: new Date(expSec * 1000),
  };
}

export function resolvePublicWebBaseUrl(): string {
  const webOrigin = process.env.WEB_ORIGIN || 'http://localhost:5173';
  const primaryOrigin = webOrigin
    .split(',')
    .map((s) => s.trim())
    .find(Boolean);
  return (primaryOrigin || 'http://localhost:5173').replace(/\/+$/, '');
}
