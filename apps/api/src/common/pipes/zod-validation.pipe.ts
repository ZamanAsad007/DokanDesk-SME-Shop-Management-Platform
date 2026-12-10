import { PipeTransform, Injectable, BadRequestException } from '@nestjs/common';
import { ZodSchema, ZodError } from 'zod';
import { ApiErrorCode } from '@dokandesk/shared';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const zodErr = result.error as ZodError;
      const details = zodErr.errors.reduce<Record<string, string>>((acc, curr) => {
        const field = curr.path.join('.') || 'root';
        acc[field] = curr.message;
        return acc;
      }, {});

      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Input validation failed',
        details,
      });
    }
    return result.data;
  }
}
