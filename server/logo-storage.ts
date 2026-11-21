import type { Env } from './types';
import { productionOrigin } from './production-policy.ts';

const CHUNK_BYTES = 128 * 1024;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const supportedMime = new Set(['image/png', 'image/jpeg', 'image/webp']);
type LogoEnvironment = Pick<
  Env,
  | 'DB'
  | 'FILES'
  | 'STAGING_RESTRICTED'
  | 'STAGING_FILES_MODE'
  | 'PRODUCTION_RELEASE_MODE'
  | 'PRODUCTION_LOGO_STORAGE'
  | 'APP_ORIGIN'
>;
export interface StoredLogo {
  body: ReadableStream<Uint8Array> | ArrayBuffer;
  httpMetadata?: R2HTTPMetadata;
}
function usesD1(env: LogoEnvironment): boolean {
  if (env.PRODUCTION_LOGO_STORAGE !== undefined || env.PRODUCTION_RELEASE_MODE !== undefined) {
    if (
      env.PRODUCTION_LOGO_STORAGE !== 'd1' ||
      !env.PRODUCTION_RELEASE_MODE ||
      env.APP_ORIGIN !== productionOrigin(env) ||
      env.STAGING_RESTRICTED ||
      env.STAGING_FILES_MODE ||
      env.FILES
    )
      throw new Error('LOGO_STORAGE_CONFIGURATION_INVALID');
    return true;
  }
  if (env.STAGING_FILES_MODE === undefined) return false;
  if (env.STAGING_FILES_MODE !== 'd1' || env.STAGING_RESTRICTED !== 'true')
    throw new Error('LOGO_STORAGE_CONFIGURATION_INVALID');
  return true;
}
function r2(env: LogoEnvironment): R2Bucket {
  if (!env.FILES) throw new Error('LOGO_STORAGE_NOT_CONFIGURED');
  return env.FILES;
}
function bytesFromBlob(value: unknown): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value) && value.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
    return Uint8Array.from(value);
  throw new Error('LOGO_STORAGE_INTEGRITY_FAILED');
}
export async function putLogo(
  env: LogoEnvironment,
  key: string,
  bytes: Uint8Array,
  mime: string,
): Promise<void> {
  const useD1 = usesD1(env);
  if (!key || !bytes.byteLength || bytes.byteLength > MAX_LOGO_BYTES || !supportedMime.has(mime))
    throw new Error('LOGO_STORAGE_INVALID_OBJECT');
  if (!useD1) {
    await r2(env).put(key, bytes as ArrayBufferView, { httpMetadata: { contentType: mime } });
    return;
  }
  const count = Math.ceil(bytes.byteLength / CHUNK_BYTES);
  const statements = [
    env.DB.prepare('DELETE FROM staging_logo_objects WHERE object_key=?').bind(key),
    env.DB.prepare(
      'INSERT INTO staging_logo_objects(object_key,content_type,byte_size,chunk_count) VALUES (?,?,?,?)',
    ).bind(key, mime, bytes.byteLength, count),
  ];
  for (let part = 0; part < count; part++) {
    const chunk = bytes.slice(part * CHUNK_BYTES, (part + 1) * CHUNK_BYTES);
    statements.push(
      env.DB.prepare('INSERT INTO staging_logo_chunks(object_key,part,body) VALUES (?,?,?)').bind(
        key,
        part,
        chunk.buffer,
      ),
    );
  }
  // D1 batch is transactional: a replacement either retains the previous object or publishes all chunks.
  await env.DB.batch(statements);
}
export async function getLogo(env: LogoEnvironment, key: string): Promise<StoredLogo | null> {
  if (!usesD1(env)) {
    const object = await r2(env).get(key);
    return object ? { body: object.body, httpMetadata: object.httpMetadata } : null;
  }
  const object = await env.DB.prepare(
    'SELECT content_type,byte_size,chunk_count FROM staging_logo_objects WHERE object_key=?',
  )
    .bind(key)
    .first<{ content_type: string; byte_size: number; chunk_count: number }>();
  if (!object) return null;
  if (
    !supportedMime.has(object.content_type) ||
    object.byte_size < 1 ||
    object.byte_size > MAX_LOGO_BYTES ||
    object.chunk_count !== Math.ceil(object.byte_size / CHUNK_BYTES)
  )
    throw new Error('LOGO_STORAGE_INTEGRITY_FAILED');
  const result = await env.DB.prepare(
    'SELECT part,body FROM staging_logo_chunks WHERE object_key=? ORDER BY part',
  )
    .bind(key)
    .all<{ part: number; body: unknown }>();
  if (result.results.length !== object.chunk_count)
    throw new Error('LOGO_STORAGE_INTEGRITY_FAILED');
  const body = new Uint8Array(object.byte_size);
  let offset = 0;
  for (const [index, row] of result.results.entries()) {
    const chunk = bytesFromBlob(row.body);
    const expected = Math.min(CHUNK_BYTES, object.byte_size - offset);
    if (row.part !== index || chunk.byteLength !== expected)
      throw new Error('LOGO_STORAGE_INTEGRITY_FAILED');
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (offset !== object.byte_size) throw new Error('LOGO_STORAGE_INTEGRITY_FAILED');
  return { body: body.buffer, httpMetadata: { contentType: object.content_type } };
}
export async function deleteLogo(env: LogoEnvironment, key: string): Promise<void> {
  if (!usesD1(env)) {
    await r2(env).delete(key);
    return;
  }
  await env.DB.prepare('DELETE FROM staging_logo_objects WHERE object_key=?').bind(key).run();
}

// Compare the previously authorized logo reference before publishing a replacement.
// A concurrent winner owns its new object; a losing upload cleans up only its own object.
export async function replaceLogo(
  env: LogoEnvironment,
  tenantId: string,
  previousKey: string | null,
  key: string,
  bytes: Uint8Array,
  mime: string,
): Promise<boolean> {
  await putLogo(env, key, bytes, mime);
  let updated: { id: string } | null;
  try {
    updated = await env.DB.prepare(
      'UPDATE tenants SET logo_key=? WHERE id=? AND logo_key IS ? RETURNING id',
    )
      .bind(key, tenantId, previousKey)
      .first<{ id: string }>();
  } catch (error) {
    await deleteLogo(env, key);
    throw error;
  }
  if (!updated) {
    await deleteLogo(env, key);
    return false;
  }
  if (previousKey) await deleteLogo(env, previousKey);
  return true;
}
