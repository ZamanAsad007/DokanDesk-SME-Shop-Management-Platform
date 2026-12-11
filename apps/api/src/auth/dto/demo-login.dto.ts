import { z } from 'zod';

export const demoLoginSchema = z.object({
  role: z.enum(['OWNER', 'MANAGER', 'CASHIER']).default('OWNER'),
});

export type DemoLoginDto = z.infer<typeof demoLoginSchema>;
