import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  buildCorsOptions,
  buildHelmetOptions,
  MAX_UPLOAD_BYTES,
  sanitizeDownloadFilename,
} from './security.config.js';
import { ImageUploadService } from '../../catalog/services/image-upload.service.js';

describe('Security Configuration & Upload Validation', () => {
  it('builds strict CORS options from comma-separated origins', () => {
    const cors = buildCorsOptions('http://localhost:5173, https://app.dokandesk.test');
    const originFn = cors.origin as (
      origin: string | undefined,
      cb: (err: Error | null, allow?: boolean) => void,
    ) => void;

    let allowedResult: boolean | undefined;
    originFn('https://app.dokandesk.test', (err, allow) => {
      expect(err).toBeNull();
      allowedResult = allow;
    });
    expect(allowedResult).toBe(true);

    let rejectedErr: Error | null = null;
    originFn('https://evil.example.com', (err, allow) => {
      rejectedErr = err;
      expect(allow).toBe(false);
    });
    expect(rejectedErr).toBeInstanceOf(Error);
  });

  it('configures Helmet with referrer policy and cross-origin resource policy', () => {
    const helmetOpts = buildHelmetOptions();
    expect(helmetOpts.crossOriginResourcePolicy).toEqual({ policy: 'cross-origin' });
    expect(helmetOpts.referrerPolicy).toEqual({ policy: 'no-referrer' });
  });

  it('sanitizes filenames for Content-Disposition headers', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd\r\nSet-Cookie: evil')).toBe(
      '.._.._etc_passwd__Set-Cookie__evil',
    );
    expect(sanitizeDownloadFilename('receipt-2026_01.pdf')).toBe('receipt-2026_01.pdf');
    expect(sanitizeDownloadFilename('')).toBe('download');
  });

  it('rejects invalid tenant IDs, unsupported MIME types, oversized files, and spoofed magic bytes', async () => {
    const service = new ImageUploadService();
    const validTenantId = '11111111-1111-4111-8111-111111111111';

    await expect(
      service.saveProductImage('../escape', {
        filename: 'a.png',
        mimetype: 'image/png',
        size: 8,
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.saveProductImage(validTenantId, {
        filename: 'a.svg',
        mimetype: 'image/svg+xml',
        size: 10,
        buffer: Buffer.from('<svg></svg>'),
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.saveProductImage(validTenantId, {
        filename: 'big.png',
        mimetype: 'image/png',
        size: MAX_UPLOAD_BYTES + 1,
        buffer: Buffer.alloc(16),
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.saveProductImage(validTenantId, {
        filename: 'fake.png',
        mimetype: 'image/png',
        size: 12,
        buffer: Buffer.from('not-a-real-png'),
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
