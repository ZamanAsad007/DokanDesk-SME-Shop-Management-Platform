import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiErrorCode } from '@dokandesk/shared';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

@Injectable()
export class ExpenseAttachmentService {
  private readonly maxSizeBytes = 5 * 1024 * 1024; // 5 MB

  async saveAttachment(
    tenantId: string,
    expenseId: string,
    input: { filename: string; mimetype: string; base64Data: string },
  ): Promise<{
    filename: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    storagePath: string;
    url: string;
  }> {
    const ext = MIME_TO_EXT[input.mimetype];
    if (!ext) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid attachment MIME type. Allowed: image/jpeg, image/png, image/webp, application/pdf',
      });
    }

    const base64Clean = input.base64Data.includes(',')
      ? input.base64Data.split(',')[1] ?? ''
      : input.base64Data;
    const buffer = Buffer.from(base64Clean, 'base64');

    if (buffer.length === 0) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Attachment file is empty',
      });
    }

    if (buffer.length > this.maxSizeBytes) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Attachment exceeds maximum allowed size of 5 MB',
      });
    }

    const safeFilename = `${crypto.randomUUID()}.${ext}`;
    const tenantDir = path.resolve(process.cwd(), 'uploads', 'expenses', tenantId);
    await fs.mkdir(tenantDir, { recursive: true });

    const storagePath = path.join(tenantDir, safeFilename);
    await fs.writeFile(storagePath, buffer);

    const originalName = path.basename(input.filename).slice(0, 255) || safeFilename;
    const url = `/api/v1/accounts/expenses/${expenseId}/attachments/${safeFilename}`;

    return {
      filename: safeFilename,
      originalName,
      mimeType: input.mimetype,
      sizeBytes: buffer.length,
      storagePath,
      url,
    };
  }

  async readAttachmentFile(storagePath: string): Promise<Buffer> {
    try {
      return await fs.readFile(storagePath);
    } catch {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Attachment file not found on storage',
      });
    }
  }

  async removeAttachmentFile(storagePath: string): Promise<void> {
    try {
      await fs.unlink(storagePath);
    } catch {
      // Ignore if file was already removed
    }
  }
}
