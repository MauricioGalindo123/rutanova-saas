import { APPROVED_LEGAL_DOCUMENTS, APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';
import type { Env } from './types.ts';
import { HTTPException } from 'hono/http-exception';

async function hash(value: string) {
  const result = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function unavailable(message: string): never {
  throw new HTTPException(503, {
    res: Response.json({ error: message, code: 'LEGAL_DOCUMENTS_UNAVAILABLE' }, { status: 503 }),
  });
}

// Publication is independent of opening accounts, email approval or accepting an agreement.
export function legalEffectiveAt(env: Pick<Env, 'PRODUCTION_LEGAL_EFFECTIVE_AT'>) {
  const value = env.PRODUCTION_LEGAL_EFFECTIVE_AT || '';
  const timestamp = Date.parse(value);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString() !== value ||
    timestamp > Date.now()
  )
    return null;
  return value;
}

export async function legalPacket(env: Env) {
  const effectiveAt = legalEffectiveAt(env);
  if (
    env.PRODUCTION_LEGAL_APPROVED !== 'true' ||
    env.PRODUCTION_LEGAL_VERSION !== APPROVED_LEGAL_VERSION ||
    !effectiveAt
  )
    unavailable('Los documentos legales todavía no están disponibles.');
  const operator = {
    name: env.LEGAL_OPERATOR_NAME?.trim() || '',
    address: env.LEGAL_OPERATOR_ADDRESS?.trim() || '',
    ruc: env.LEGAL_OPERATOR_RUC?.trim() || '',
    email: env.LEGAL_CONTACT_EMAIL?.trim() || '',
  };
  if (!operator.name || !operator.address || operator.email !== 'rutanovasaas@gmail.com')
    unavailable('Información del operador incompleta.');
  const documents = await Promise.all(
    APPROVED_LEGAL_DOCUMENTS.map(async (doc) => ({
      ...doc,
      effectiveAt,
      sha256: await hash(doc.markdown),
    })),
  );
  const digest = await hash(
    JSON.stringify({ version: APPROVED_LEGAL_VERSION, effectiveAt, documents, operator }),
  );
  return { version: APPROVED_LEGAL_VERSION, effectiveAt, digest, documents, operator };
}

export async function validatePublicLegalSelection(
  env: Env,
  data: { privacyLegalVersion?: string; privacyLegalDigest?: string },
) {
  if (env.PRODUCTION_RELEASE_MODE === undefined) return;
  const packet = await legalPacket(env);
  if (data.privacyLegalVersion !== packet.version || data.privacyLegalDigest !== packet.digest)
    throw new HTTPException(409, {
      res: Response.json(
        {
          error:
            'La información de privacidad cambió. Actualiza el formulario y revísala antes de enviar.',
          code: 'LEGAL_VERSION_CHANGED',
        },
        { status: 409 },
      ),
    });
}
