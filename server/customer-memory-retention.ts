export async function purgeExpiredCustomerMemory(
  DB: D1Database,
  options: {
    tenantId?: string;
    now?: Date;
    batchSize?: number;
    dryRun: boolean;
  },
) {
  const at = (options.now || new Date()).toISOString();
  const size = Math.max(1, Math.min(500, Math.floor(options.batchSize || 100)));
  const scoped = options.tenantId ? ' AND tenant_id=?' : '';
  const values = [at, ...(options.tenantId ? [options.tenantId] : [])];
  const total = await DB.prepare(
    'SELECT COUNT(*) AS total FROM customer_device_preferences WHERE expires_at<=?' + scoped,
  )
    .bind(...values)
    .first<{ total: number }>();
  const expired = Number(total?.total || 0);
  if (options.dryRun || expired === 0)
    return { expired, purged: 0, more: expired > 0, dryRun: options.dryRun };
  const result = await DB.batch<{ id: string }>([
    DB.prepare(
      'DELETE FROM customer_device_preferences WHERE id IN (SELECT id FROM customer_device_preferences WHERE expires_at<=?' +
        scoped +
        ' ORDER BY expires_at,id LIMIT ?) AND expires_at<=? RETURNING id',
    ).bind(...values, size, at),
    DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,metadata) SELECT ?,?,NULL,'customer_memory.expired_purged',json_object('count',changes(),'expiredOnly',1) WHERE changes()>0",
    ).bind(crypto.randomUUID(), options.tenantId || null),
  ]);
  return {
    expired,
    purged: result[0].results.length,
    more: expired > result[0].results.length,
    dryRun: false,
  };
}
