import type { Hono } from 'hono';
import { z } from 'zod';
import { APPROVED_LEGAL_DOCUMENTS, APPROVED_LEGAL_VERSION } from '../shared/approved-legal';
import type { Env, AppEnvironment } from './types';
import { authorize, audit, body, fail, hash, id, now, rateLimit } from './lib';
import { production } from './production-policy';

export const legalAcceptanceFields = {
  legalVersion: z.string().min(1).max(100).optional(),
  legalDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  dpaAccepted: z.boolean().optional(),
  authorityConfirmed: z.boolean().optional(),
};
type Acceptance = {
  termsAccepted: boolean;
  legalVersion?: string;
  legalDigest?: string;
  dpaAccepted?: boolean;
  authorityConfirmed?: boolean;
};
export async function legalPacket(env: Env) {
  if (
    env.PRODUCTION_LEGAL_APPROVED !== 'true' ||
    env.PRODUCTION_LEGAL_VERSION !== APPROVED_LEGAL_VERSION
  )
    fail(
      503,
      'Los documentos legales todavía no están disponibles.',
      'LEGAL_DOCUMENTS_UNAVAILABLE',
    );
  const operator = {
    name: env.LEGAL_OPERATOR_NAME?.trim() || '',
    address: env.LEGAL_OPERATOR_ADDRESS?.trim() || '',
    ruc: env.LEGAL_OPERATOR_RUC?.trim() || '',
    email: env.LEGAL_CONTACT_EMAIL?.trim() || '',
  };
  if (!operator.name || !operator.address || !operator.email)
    fail(503, 'Información del operador incompleta.', 'LEGAL_DOCUMENTS_UNAVAILABLE');
  const documents = await Promise.all(
    APPROVED_LEGAL_DOCUMENTS.map(async (doc) => ({ ...doc, sha256: await hash(doc.markdown) })),
  );
  const digest = await hash(
    JSON.stringify({ version: APPROVED_LEGAL_VERSION, documents, operator }),
  );
  return { version: APPROVED_LEGAL_VERSION, digest, documents, operator };
}
export async function legalRegistrationStatements(
  env: Env,
  tenantId: string,
  userId: string,
  data: Acceptance,
) {
  if (!production(env)) return [];
  const packet = await legalPacket(env);
  if (data.termsAccepted !== true || data.dpaAccepted !== true || data.authorityConfirmed !== true)
    fail(
      422,
      'Acepta los términos y el acuerdo de tratamiento como representante del negocio.',
      'LEGAL_ACCEPTANCE_REQUIRED',
    );
  if (data.legalVersion !== packet.version || data.legalDigest !== packet.digest)
    fail(
      409,
      'Los documentos cambiaron. Vuelve a revisarlos antes de aceptar.',
      'LEGAL_VERSION_CHANGED',
    );
  const accepted = now();
  return [
    env.DB.prepare(
      'INSERT INTO legal_releases(version,digest,documents_json,operator_json,created_at) VALUES(?,?,?,?,?) ON CONFLICT(version) DO NOTHING',
    ).bind(
      packet.version,
      packet.digest,
      JSON.stringify(packet.documents),
      JSON.stringify(packet.operator),
      accepted,
    ),
    env.DB.prepare(
      'INSERT INTO legal_acceptances(id,tenant_id,user_id,release_digest,terms_accepted,dpa_accepted,authority_confirmed,accepted_at) VALUES(?,?,?,?,1,1,1,?) ON CONFLICT(tenant_id,user_id,release_digest) DO NOTHING',
    ).bind(id(), tenantId, userId, packet.digest, accepted),
  ];
}
export async function validateLegalRegistration(env: Env, data: Acceptance) {
  if (!production(env)) return;
  await legalRegistrationStatements(env, 'validation-only', 'validation-only', data);
  const release = await env.DB.prepare('SELECT digest FROM legal_releases WHERE version=?')
    .bind(data.legalVersion)
    .first<{ digest: string }>();
  if (release && release.digest !== data.legalDigest)
    fail(
      409,
      'El contenido de esta versión cambió. El operador debe publicar una versión nueva.',
      'LEGAL_VERSION_REUSED',
    );
}
export function registerLegalAcceptance(app: Hono<AppEnvironment>) {
  app.get('/api/legal/documents', async (c) => c.json(await legalPacket(c.env)));
  app.get('/api/legal/acceptance', async (c) => {
    const current = await authorize(c);
    const packet = await legalPacket(c.env);
    const acceptance = await c.env.DB.prepare(
      'SELECT accepted_at AS acceptedAt FROM legal_acceptances WHERE tenant_id=? AND user_id=? AND release_digest=?',
    )
      .bind(current.tenant.id, current.user.id, packet.digest)
      .first();
    return c.json({
      version: packet.version,
      digest: packet.digest,
      acceptance: acceptance || null,
      required: !acceptance,
    });
  });
  app.post('/api/legal/acceptance', async (c) => {
    const current = await authorize(c, undefined, true);
    await rateLimit(c, 'legal-acceptance', 10, 3600, current.user.id);
    const data = await body(
      c,
      z.object({ termsAccepted: z.literal(true), ...legalAcceptanceFields }).strict(),
    );
    await validateLegalRegistration(c.env, data);
    const statements = await legalRegistrationStatements(
      c.env,
      current.tenant.id,
      current.user.id,
      data,
    );
    if (!statements.length) fail(404, 'No disponible en este entorno.');
    await c.env.DB.batch(statements);
    await audit(c, 'legal.accept', current.tenant.id, {
      version: data.legalVersion,
      digest: data.legalDigest,
      dpaAccepted: true,
      authorityConfirmed: true,
    });
    return c.json({ accepted: true });
  });
}
