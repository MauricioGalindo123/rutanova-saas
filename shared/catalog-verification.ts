import { limaNow, validDate } from './fulfillment.ts';
/** Review evidence is separate from source flags and from commercial permission. */
export const AGENCY_REVIEW_STATES = [
  'VERIFICADA Y HABILITABLE',
  'OPERATIVA CON RESTRICCIONES',
  'PENDIENTE DE CONFIRMACIÓN',
  'INACTIVA O CERRADA',
  'NO PUBLICADA',
  'BLOQUEADA POR DATOS INCONSISTENTES',
] as const;
export type AgencyReviewState = (typeof AGENCY_REVIEW_STATES)[number];
export interface AgencyReviewEvidence {
  carrierId: string;
  published: boolean | null;
  inconsistent: boolean;
  currentOperationConfirmed: boolean;
  destinationCollectionConfirmed: boolean;
  closedConfirmed: boolean;
  restrictions: string[];
  evidenceUrl: string | null;
  evidenceDate: string | null;
  commercialPermissionReference: string | null;
}
const officialEvidenceRoots: Record<string, string[]> = {
  shalom: ['shalom.com.pe', 'shalom.pe'],
  marvisur: ['expresomarvisur.com'],
};
export function classifyAgencyReview(
  e: AgencyReviewEvidence,
  reviewedOn = limaNow().date,
): {
  state: AgencyReviewState;
  commerciallyEligible: boolean;
} {
  let officialUrl = false;
  try {
    const url = new URL(e.evidenceUrl || '');
    const roots = officialEvidenceRoots[e.carrierId] || [];
    officialUrl =
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      roots.some((root) => url.hostname === root || url.hostname.endsWith('.' + root));
  } catch {
    /* Missing evidence stays unknown. */
  }
  const evidenced =
    officialUrl &&
    validDate(reviewedOn) &&
    validDate(e.evidenceDate || '') &&
    e.evidenceDate! <= reviewedOn;
  let state: AgencyReviewState;
  if (e.inconsistent) state = 'BLOQUEADA POR DATOS INCONSISTENTES';
  else if (e.closedConfirmed && evidenced) state = 'INACTIVA O CERRADA';
  else if (e.published === false) state = 'NO PUBLICADA';
  else if (!e.currentOperationConfirmed || !e.destinationCollectionConfirmed || !evidenced)
    state = 'PENDIENTE DE CONFIRMACIÓN';
  else if (e.restrictions.length) state = 'OPERATIVA CON RESTRICCIONES';
  else state = 'VERIFICADA Y HABILITABLE';
  return {
    state,
    commerciallyEligible:
      state === 'VERIFICADA Y HABILITABLE' && !!e.commercialPermissionReference?.trim(),
  };
}
/** Never infer home pickup from collection at the destination counter (or vice versa). */
export function reviewedServiceCapabilities(values: {
  dispatch?: boolean | null;
  destinationCollection?: boolean | null;
  homePickup?: boolean | null;
}) {
  return {
    dispatch: typeof values.dispatch === 'boolean' ? values.dispatch : null,
    destinationCollection:
      typeof values.destinationCollection === 'boolean' ? values.destinationCollection : null,
    homePickup: typeof values.homePickup === 'boolean' ? values.homePickup : null,
  };
}
