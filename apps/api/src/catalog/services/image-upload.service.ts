import { Injectable, BadRequestException } from '@nestjs/common';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiErrorCode } from '@dokandesk/shared';
import { MAX_UPLOAD_BYTES } from '../../common/security/security.config.js';

export interface UploadedFileDto {
  filename: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasMatchingMagicBytes(mimetype: string, buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimetype === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

@Injectable()
export class ImageUploadService {
  private readonly allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
  private readonly maxSizeBytes = MAX_UPLOAD_BYTES; // 5 MB

  /**
   * Validates and saves an uploaded product image to tenant-isolated local storage.
   */
  async saveProductImage(
    tenantId: string,
    file: { filename: string; mimetype: string; size: number; buffer: Buffer },
  ): Promise<{ url: string; filename: string; size: number }> {
    if (!UUID_REGEX.test(tenantId)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid tenant identifier for file upload',
      });
    }

    if (!this.allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid file format. Allowed formats: JPEG, PNG, WebP',
      });
    }

    if (file.size <= 0 || file.buffer.length <= 0) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Uploaded image file is empty',
      });
    }

    if (file.size > this.maxSizeBytes || file.buffer.length > this.maxSizeBytes) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'File size exceeds maximum allowed limit of 5 MB',
      });
    }

    if (!hasMatchingMagicBytes(file.mimetype, file.buffer)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Image contents do not match declared MIME type',
      });
    }

    const ext = file.mimetype.split('/')[1] || 'png';
    const fileId = crypto.randomUUID();
    const safeFilename = `${fileId}.${ext}`;

    const baseUploadDir = path.resolve(process.cwd(), 'uploads', 'products');
    const tenantUploadDir = path.resolve(baseUploadDir, tenantId);
    if (!tenantUploadDir.startsWith(`${baseUploadDir}${path.sep}`)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid upload destination path',
      });
    }

    await fs.mkdir(tenantUploadDir, { recursive: true });

    const filePath = path.resolve(tenantUploadDir, safeFilename);
    await fs.writeFile(filePath, file.buffer);

    const publicUrl = `/uploads/products/${tenantId}/${safeFilename}`;

    return {
      url: publicUrl,
      filename: safeFilename,
      size: file.size,
    };
  }
}
