import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAgencyReview,
  reviewedServiceCapabilities,
  AGENCY_REVIEW_STATES,
} from '../shared/catalog-verification.ts';
const evidence = {
  carrierId: 'shalom',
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
    evidenceUrl: 'https://shalom.com.pe/agencias',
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
      evidenceUrl: 'https://shalom.com.pe/agencias',
      evidenceDate: '2026-99-99',
      commercialPermissionReference: 'PERMISO-SINTETICO',
    }).commerciallyEligible,
    false,
  );
});

test('evidence must belong to the selected carrier, without lookalike domains, credentials or custom ports', () => {
  const confirmed = {
    ...evidence,
    currentOperationConfirmed: true,
    destinationCollectionConfirmed: true,
    evidenceDate: '2026-11-13',
    commercialPermissionReference: 'PERMISO-SINTETICO',
  };
  for (const evidenceUrl of [
    'https://example.test/official',
    'https://shalom.com.pe.example.test/agencias',
    'https://fake-shalom.com.pe/agencias',
    'https://shalom.com.pe@evil.test/agencias',
    'https://operator:password@shalom.com.pe/agencias',
    'https://shalom.com.pe:8443/agencias',
    'http://shalom.com.pe/agencias',
    'https://expresomarvisur.com/sucursales',
  ]) {
    const classified = classifyAgencyReview({ ...confirmed, evidenceUrl }, '2026-11-15');
    assert.equal(classified.state, 'PENDIENTE DE CONFIRMACIÓN');
    assert.equal(classified.commerciallyEligible, false);
  }
  assert.equal(
    classifyAgencyReview(
      { ...confirmed, evidenceUrl: 'https://flota.shalom.com.pe/faq/tyc' },
      '2026-11-15',
    ).commerciallyEligible,
    true,
  );
  assert.equal(
    classifyAgencyReview(
      {
        ...confirmed,
        carrierId: 'marvisur',
        evidenceUrl: 'https://www.expresomarvisur.com/sucursales',
      },
      '2026-11-15',
    ).commerciallyEligible,
    true,
  );
  assert.equal(
    classifyAgencyReview(
      { ...confirmed, carrierId: 'unknown', evidenceUrl: 'https://shalom.com.pe/agencias' },
      '2026-11-15',
    ).commerciallyEligible,
    false,
  );
});

test('future evidence and invalid review dates cannot confirm operation or closure', () => {
  const confirmed = {
    ...evidence,
    evidenceUrl: 'https://shalom.com.pe/agencias',
    evidenceDate: '2026-11-16',
    currentOperationConfirmed: true,
    destinationCollectionConfirmed: true,
    commercialPermissionReference: 'PERMISO-SINTETICO',
  };
  assert.equal(classifyAgencyReview(confirmed, '2026-11-15').state, 'PENDIENTE DE CONFIRMACIÓN');
  assert.equal(
    classifyAgencyReview({ ...confirmed, closedConfirmed: true }, '2026-11-15').state,
    'PENDIENTE DE CONFIRMACIÓN',
  );
  assert.equal(classifyAgencyReview(confirmed, 'invalid').commerciallyEligible, false);
  assert.equal(
    classifyAgencyReview({ ...confirmed, evidenceDate: '2026-11-15' }, '2026-11-15')
      .commerciallyEligible,
    true,
  );
});
