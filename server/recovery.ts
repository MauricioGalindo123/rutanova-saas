// Binding-level R2 tools: no HTTP route and no production destination is inferred.
export interface ObjectBackup {
  key: string;
  size: number;
  sha256: string;
  body: Uint8Array;
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
}
async function sha256(bytes: Uint8Array) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('');
}
export async function* exportR2Objects(
  bucket: R2Bucket,
  maxObjectBytes = 20 * 1024 * 1024,
): AsyncGenerator<ObjectBackup> {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const item of page.objects) {
      const object = await bucket.get(item.key);
      if (!object || object.size > maxObjectBytes)
        throw new Error('RECOVERY_OBJECT_UNAVAILABLE_OR_TOO_LARGE');
      const body = new Uint8Array(await object.arrayBuffer());
      yield {
        key: item.key,
        size: body.byteLength,
        sha256: await sha256(body),
        body,
        httpMetadata: object.httpMetadata,
        customMetadata: object.customMetadata,
      };
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
export async function restoreR2Objects(
  bucket: R2Bucket,
  objects: ObjectBackup[],
  target: 'isolated-local',
) {
  if (target !== 'isolated-local') throw new Error('RECOVERY_REQUIRES_ISOLATED_LOCAL_TARGET');
  const keys = new Set<string>();
  // Validate the full input and destination before the first PUT. R2 itself has no multi-object transaction.
  for (const object of objects) {
    if (
      !object.key ||
      keys.has(object.key) ||
      object.size !== object.body.byteLength ||
      (await sha256(object.body)) !== object.sha256
    )
      throw new Error('RECOVERY_OBJECT_INTEGRITY_FAILED');
    keys.add(object.key);
    if (await bucket.head(object.key)) throw new Error('RECOVERY_TARGET_NOT_EMPTY');
  }
  for (const object of objects) {
    const result = await bucket.put(object.key, object.body as ArrayBufferView, {
      httpMetadata: object.httpMetadata,
      customMetadata: object.customMetadata,
      onlyIf: { etagDoesNotMatch: '*' },
    });
    if (!result) throw new Error('RECOVERY_TARGET_CHANGED');
  }
  return { restored: objects.length };
}
