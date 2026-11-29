import { z } from 'zod';
import { Role } from '@dokandesk/shared';

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(128).optional(),
  phone: z.string().trim().max(32).optional(),
  role: z
    .enum([Role.OWNER, Role.MANAGER, Role.CASHIER, Role.ACCOUNTANT, Role.STOREKEEPER])
    .optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  managerPin: z.string().trim().min(4).max(16).optional(),
  branchIds: z.array(z.string().uuid()).optional(),
});

export const setManagerPinSchema = z.object({
  managerPin: z.string().trim().min(4, 'Manager PIN must be at least 4 characters').max(16),
});

export type UpdateUserDto = z.infer<typeof updateUserSchema>;
export type SetManagerPinDto = z.infer<typeof setManagerPinSchema>;
