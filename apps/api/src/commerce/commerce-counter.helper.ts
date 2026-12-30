import { Prisma } from '@prisma/client';

/**
 * Allocates a gap-free sequential number per tenant and counter type using a row lock.
 */
export async function allocateCommerceNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
  counterType: 'ONLINE_ORDER' | 'SHIPMENT' | 'COD_REMITTANCE',
  prefix: string,
): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO commerce_counters (id, tenant_id, counter_type, last_seq, updated_at)
    VALUES (gen_random_uuid(), ${tenantId}::uuid, ${counterType}, 0, NOW())
    ON CONFLICT (tenant_id, counter_type) DO NOTHING
  `;

  const [counter] = await tx.$queryRaw<Array<{ id: string; last_seq: number }>>`
    SELECT id, last_seq
    FROM commerce_counters
    WHERE tenant_id = ${tenantId}::uuid AND counter_type = ${counterType}
    FOR UPDATE
  `;

  const nextSeq = Number(counter.last_seq) + 1;

  await tx.commerceCounter.update({
    where: { id: counter.id },
    data: { last_seq: nextSeq },
  });

  return `${prefix}-${String(nextSeq).padStart(6, '0')}`;
}
