import { describe, it, expect } from 'vitest';
import pino from 'pino';
import { REDACTED_PATHS } from './logger.service.js';

describe('Logger Service Sensitive Data Redaction', () => {
  it('redacts sensitive fields like passwords, tokens, and PINs from log records', async () => {
    let capturedLog = '';
    const destination = {
      write(chunk: string) {
        capturedLog += chunk;
      },
    };

    const testLogger = pino(
      {
        level: 'info',
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      },
      destination,
    );

    testLogger.info(
      {
        user: {
          id: 'u1',
          email: 'user@example.com',
          password: 'my-super-secret-password-123',
          pin: '1234',
          managerPin: '9876',
          phone: '+8801712345678',
        },
        token: 'jwt.token.string',
        resetToken: 'reset-raw-token-abc',
        headers: {
          authorization: 'Bearer secret_access_token',
          cookie: 'session=secret_cookie_val',
        },
        metadata: [
          {
            accessToken: 'nested-access-token',
            phone: '+8801811223344',
          },
        ],
      },
      'User logged in',
    );

    expect(capturedLog).not.toContain('my-super-secret-password-123');
    expect(capturedLog).not.toContain('1234');
    expect(capturedLog).not.toContain('9876');
    expect(capturedLog).not.toContain('+8801712345678');
    expect(capturedLog).not.toContain('+8801811223344');
    expect(capturedLog).not.toContain('jwt.token.string');
    expect(capturedLog).not.toContain('reset-raw-token-abc');
    expect(capturedLog).not.toContain('secret_access_token');
    expect(capturedLog).not.toContain('secret_cookie_val');
    expect(capturedLog).not.toContain('nested-access-token');
    expect(capturedLog).toContain('[REDACTED]');
  });
});
