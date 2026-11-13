import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAgencyReview,
  reviewedServiceCapabilities,
  AGENCY_REVIEW_STATES,
} from '../shared/catalog-verification.ts';
const evidence = {
  published: true,
  inconsistent: false,
  currentOperationConfirmed: false,
  destinationCollectionConfirmed: false,
  closedConfirmed: false,
  restrictions: [],
  evidenceUrl: null,
  evidenceDate: null,
  commercialPermissionReference: null,
};
test('historical published flags cannot prove operation, destination collection or license', () => {
  assert.deepEqual(classifyAgencyReview(evidence), {
    state: 'PENDIENTE DE CONFIRMACIÓN',
    commerciallyEligible: false,
  });
  assert.equal(
    classifyAgencyReview({
      ...evidence,
      currentOperationConfirmed: true,
      destinationCollectionConfirmed: true,
    }).state,
    'PENDIENTE DE CONFIRMACIÓN',
  );
});
test('six review states preserve unpublished, inconsistent, confirmed closed and restricted distinctions', () => {
  const verified = {
    ...evidence,
    currentOperationConfirmed: true,
    destinationCollectionConfirmed: true,
    evidenceUrl: 'https://example.test/official',
    evidenceDate: '2026-11-13',
  };
  const states = [
    classifyAgencyReview(verified).state,
    classifyAgencyReview({ ...verified, restrictions: ['Sólo paquetes pequeños'] }).state,
    classifyAgencyReview(evidence).state,
    classifyAgencyReview({ ...verified, closedConfirmed: true }).state,
    classifyAgencyReview({ ...evidence, published: false }).state,
    classifyAgencyReview({ ...evidence, inconsistent: true }).state,
  ];
  assert.deepEqual(states, AGENCY_REVIEW_STATES);
  assert.equal(classifyAgencyReview(verified).commerciallyEligible, false);
  assert.equal(
    classifyAgencyReview({ ...verified, commercialPermissionReference: 'PERMISO-SINTETICO' })
      .commerciallyEligible,
    true,
  );
  assert.equal(
    classifyAgencyReview({
      ...verified,
      restrictions: ['Revisión'],
      commercialPermissionReference: 'PERMISO-SINTETICO',
    }).commerciallyEligible,
    false,
  );
});
test('counter collection and home pickup remain independent unknowns', () => {
  assert.deepEqual(reviewedServiceCapabilities({ destinationCollection: true }), {
    dispatch: null,
    destinationCollection: true,
    homePickup: null,
  });
  assert.deepEqual(reviewedServiceCapabilities({ homePickup: false }), {
    dispatch: null,
    destinationCollection: null,
    homePickup: false,
  });
});
test('closure claims and invalid evidence dates cannot promote a historical row', () => {
  assert.equal(
    classifyAgencyReview({ ...evidence, closedConfirmed: true }).state,
    'PENDIENTE DE CONFIRMACIÓN',
  );
  assert.equal(
    classifyAgencyReview({
      ...evidence,
      currentOperationConfirmed: true,
      destinationCollectionConfirmed: true,
      evidenceUrl: 'https://example.test/official',
      evidenceDate: '2026-99-99',
      commercialPermissionReference: 'PERMISO-SINTETICO',
    }).commerciallyEligible,
    false,
  );
});
