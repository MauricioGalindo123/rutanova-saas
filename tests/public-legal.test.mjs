import test from 'node:test';
import assert from 'node:assert/strict';
import { publicLegalResponse, legalMarkdownHtml } from '../server/public-legal.ts';
import { legalPacket } from '../server/legal-documents.ts';
import { productionFetch } from '../server/production-gate.ts';
import { handlePublicLanding } from '../server/public-landing.ts';
import { APPROVED_LEGAL_DOCUMENTS, APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

const origin = 'https://app.rutanova.org.pe';
const paths = ['/legal/privacidad', '/legal/terminos', '/legal/tratamiento'];
function fixture(overrides = {}) {
  return {
    ENVIRONMENT: 'production',
    APP_ORIGIN: origin,
    PRODUCTION_RELEASE_MODE: 'locked',
    PRODUCTION_LEGAL_APPROVED: 'true',
    PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
    PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
    PRODUCTION_EMAIL_APPROVED: 'false',
    LEGAL_OPERATOR_NAME: 'Operador ficticio <script>alert(1)</script>',
    LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia & segura',
    LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
    EMAIL_API_TOKEN: 'synthetic-private-never-public',
    DB: {
      prepare() {
        throw Error('Legal publication must not read or write D1');
      },
    },
    ASSETS: {
      fetch() {
        throw Error('Legal publication must not expose SPA assets');
      },
    },
    ...overrides,
  };
}
test('textos aprobados condicionan el proveedor al permiso efectivo y conservan restricciones de catálogo, documentos y WhatsApp', () => {
  assert.equal(APPROVED_LEGAL_VERSION, '2026-12-22-commercial-v8');
  for (const doc of APPROVED_LEGAL_DOCUMENTS) {
    assert.doesNotMatch(doc.markdown, /Proveedor de catálogo|BORRADOR PRIVADO/);
    assert.match(doc.markdown, /Excel \(\.xlsx\)/);
    assert.match(doc.markdown, /WhatsApp/);
  }
  assert.match(APPROVED_LEGAL_DOCUMENTS[0].markdown, /no acredita permisos comerciales/);
  assert.match(
    APPROVED_LEGAL_DOCUMENTS[0].markdown,
    /incluye el tipo y número completo del documento registrado/,
  );
  assert.match(APPROVED_LEGAL_DOCUMENTS[0].markdown, /En delivery no incluye documentos/);
  assert.doesNotMatch(
    APPROVED_LEGAL_DOCUMENTS[1].markdown,
    /no cobrará suscripciones durante la etapa beta gratuita/,
  );
  assert.match(APPROVED_LEGAL_DOCUMENTS[1].markdown, /no hay cobro ni renovación automáticos/);
  assert.match(APPROVED_LEGAL_DOCUMENTS[1].markdown, /\| Pro \| S\/ 45 \| S\/ 450 \|/);
  assert.match(APPROVED_LEGAL_DOCUMENTS[1].markdown, /sin.*|no.*guías oficiales/s);
});

test('revisión aprobada de dos planes y preferencias no afirma verificaciones ni integra un proveedor inactivo', () => {
  const [privacy, terms, dpa] = APPROVED_LEGAL_DOCUMENTS.map((d) => d.markdown);
  assert.match(
    terms,
    /\| Pro \| S\/ 45 \| S\/ 450 \| Sin límite comercial mensual \| Hasta 10 usuarios/,
  );
  assert.doesNotMatch(terms, /\| Empresa \|/);
  assert.match(terms, /suscripciones, períodos y condiciones previamente contratados se conservan/);
  assert.match(terms, /no devuelve automáticamente el cupo/);
  for (const text of [privacy, dpa]) {
    assert.match(text, /30 días/);
    assert.match(text, /purga administrativa acotada/);
    assert.match(text, /por separado|separadamente/);
  }
  assert.match(privacy, /Conocer el teléfono no permite recuperar datos/);
  assert.match(privacy, /no se almacenan datos personales en localStorage/);
  assert.match(terms, /no acredita que sus oficinas estén operativas/);
  assert.match(dpa, /declara y documenta que tiene permiso/);
});
test('tres avisos se consultan con app locked sin correo, sesión, D1 o assets y con operador escapado', async () => {
  const env = fixture(),
    packet = await legalPacket(env);
  for (const path of [...paths, '/api/legal/documents']) {
    const request = new Request(origin + path, {
      headers: { Cookie: 'private-session', Authorization: 'Basic private' },
    });
    const response = await productionFetch(request, env, {}, async () => {
      throw Error('No app delegation');
    });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('www-authenticate'), null);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    const content = await response.text();
    assert.doesNotMatch(content, /synthetic-private-never-public|private-session|Basic private/);
    if (path.startsWith('/legal/')) {
      assert.match(content, /&lt;script&gt;/);
      assert.doesNotMatch(content, /<script/);
      assert.match(content, /Entrada en vigor:.*2026-11-20T17:00:00.000Z/s);
      assert.match(content, /20 de noviembre de 2026/);
      assert.match(content, /<meta name="viewport"/);
      for (const legalPath of paths) assert.ok(content.includes('href="' + legalPath + '"'));
    } else assert.deepEqual(JSON.parse(content), packet);
    const head = await publicLegalResponse(new Request(origin + path, { method: 'HEAD' }), env);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  }
});
test('sólo se abre consulta legal exacta; panel, registro, assets y APIs continúan cerrados', async () => {
  const env = fixture();
  for (const path of [
    '/login',
    '/registro',
    '/app',
    '/form/demo',
    '/assets/private.js',
    '/api/me',
    '/api/legal/acceptance',
    '/api/admin/overview',
    '/legal/terminos/',
    '/legal/desconocido',
    '/api/legal/documents/',
  ]) {
    const response = await productionFetch(new Request(origin + path), env, {}, async () => {
      throw Error('Must stay closed');
    });
    assert.equal(response.status, 503, path);
  }
  for (const path of [...paths, '/api/legal/documents'])
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const response = await publicLegalResponse(new Request(origin + path, { method }), env);
      assert.equal(response.status, 405);
      assert.equal(response.headers.get('allow'), 'GET, HEAD');
      assert.equal(await response.text(), '');
    }
  assert.equal(
    await publicLegalResponse(new Request('https://untrusted.example/legal/terminos'), env),
    null,
  );
});
test('sin aprobación, fecha real válida o versión correcta no se publican textos ni identidad', async () => {
  for (const override of [
    { PRODUCTION_LEGAL_APPROVED: 'false' },
    { PRODUCTION_LEGAL_VERSION: 'otra' },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: undefined },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-02-30T17:00:00.000Z' },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '2999-11-20T17:00:00.000Z' },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20' },
    { LEGAL_OPERATOR_NAME: '' },
    { LEGAL_CONTACT_EMAIL: 'not-an-email' },
    { LEGAL_CONTACT_EMAIL: 'other@example.test' },
  ]) {
    const response = await publicLegalResponse(
      new Request(origin + '/legal/privacidad'),
      fixture(override),
    );
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /Operador ficticio/);
  }
});
test('la excepción legal no utiliza un origen de reserva cuando APP_ORIGIN es inválido o ausente', async () => {
  for (const configuredOrigin of [undefined, '', 'https://untrusted.example', origin + '/']) {
    const env = fixture({ APP_ORIGIN: configuredOrigin });
    for (const host of [origin, 'https://rutanova-app.rutanova-saas.workers.dev']) {
      const response = await productionFetch(
        new Request(host + '/legal/privacidad'),
        env,
        {},
        async () => {
          throw Error('Invalid origin must not delegate');
        },
      );
      assert.equal(response.status, 503);
      assert.doesNotMatch(await response.text(), /Operador ficticio/);
    }
  }
});
test('la fecha de publicación integra la huella, no deriva del nombre de versión ni de una aceptación', async () => {
  const a = await legalPacket(fixture()),
    b = await legalPacket(fixture({ PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-21T02:00:00.000Z' }));
  assert.notEqual(a.digest, b.digest);
  assert.equal(b.effectiveAt, '2026-11-21T02:00:00.000Z');
  for (const doc of b.documents) assert.equal(doc.effectiveAt, b.effectiveAt);
  const response = await publicLegalResponse(
    new Request(origin + '/legal/terminos'),
    fixture({ PRODUCTION_LEGAL_EFFECTIVE_AT: b.effectiveAt }),
  );
  assert.match(await response.text(), /20 de noviembre de 2026/); // Lima, not UTC date.
});
test('landing redirige todos los avisos al mismo paquete canónico sin trasladar consultas ni cookies', async () => {
  const env = fixture();
  for (const path of paths) {
    const response = await handlePublicLanding(
      new Request('https://rutanova.org.pe' + path + '?token=synthetic-private'),
      {
        ENVIRONMENT: 'production',
        PUBLIC_ORIGIN: 'https://rutanova.org.pe',
        ASSETS: env.ASSETS,
      },
    );
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), origin + path);
    const document = await publicLegalResponse(new Request(response.headers.get('location')), env);
    assert.equal(document.status, 200);
  }
});
test('render legal no ejecuta HTML, fórmulas, links javascript ni atributos inyectados', () => {
  const result = legalMarkdownHtml(
    '# Título\n\n## Sección\n\n<script>alert(1)</script> **texto** [seguro](https://example.test/?q="injection") [malo](javascript:alert(1))\n\n| Campo | Valor |\n| --- | --- |\n| Dato | <img onerror=alert(1)> |',
  );
  assert.doesNotMatch(result, /<script|<img|href="javascript:|href="https:[^"]*"injection/);
  assert.match(result, /&lt;script&gt;/);
  assert.match(result, /<strong>texto<\/strong>/);
  assert.match(result, /<table>/);
});
