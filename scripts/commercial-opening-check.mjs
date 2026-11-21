import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPROVED_LEGAL_DOCUMENTS, APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

export const COMMERCIAL_APP_ORIGIN = 'https://app.rutanova.org.pe';
const hash = (value) => createHash('sha256').update(value).digest('hex');
export async function probeCommercialOpening(fetcher = fetch) {
  const paths = [
    '/api/health',
    '/api/production/status',
    '/api/legal/documents',
    '/login',
    '/registro',
  ];
  const checks = await Promise.all(
    paths.map(async (path) => {
      try {
        const response = await fetcher(COMMERCIAL_APP_ORIGIN + path, {
          method: 'GET',
          redirect: 'manual',
          credentials: 'omit',
          headers: { 'Cache-Control': 'no-cache' },
          signal: AbortSignal.timeout(20000),
        });
        const type = response.headers.get('content-type') || '';
        const text = await response.text();
        let data;
        if (type.includes('application/json'))
          try {
            data = JSON.parse(text);
          } catch {}
        let approvedLegal = false;
        if (path === '/api/legal/documents' && response.status === 200 && data) {
          approvedLegal =
            data.version === APPROVED_LEGAL_VERSION &&
            Array.isArray(data.documents) &&
            data.documents.length === APPROVED_LEGAL_DOCUMENTS.length &&
            APPROVED_LEGAL_DOCUMENTS.every((doc) => {
              const actual = data.documents.find((row) => row.id === doc.id);
              return (
                actual?.markdown === doc.markdown &&
                actual?.title === doc.title &&
                actual?.sha256 === hash(doc.markdown)
              );
            }) &&
            typeof data.effectiveAt === 'string' &&
            Number.isFinite(Date.parse(data.effectiveAt)) &&
            Date.parse(data.effectiveAt) <= Date.now() &&
            data.digest ===
              hash(
                JSON.stringify({
                  version: data.version,
                  effectiveAt: data.effectiveAt,
                  documents: data.documents,
                  operator: data.operator,
                }),
              );
        }
        // Never persist operator identity, HTML, tokens, cookies or complete API bodies.
        return {
          path,
          status: response.status,
          basicAuth: response.headers.has('www-authenticate'),
          redirect: response.headers.has('location'),
          ...(path === '/api/health' ? { healthy: data?.status === 'ok' } : {}),
          ...(path === '/api/production/status'
            ? {
                commercial: data?.commercial === true,
                publicRegistrationEnabled: data?.publicRegistrationEnabled === true,
                paymentsDisabled: data?.paymentsEnabled === false,
              }
            : {}),
          ...(path === '/api/legal/documents' ? { approvedLegal } : {}),
          ...(['/login', '/registro'].includes(path)
            ? {
                applicationPage:
                  type.startsWith('text/html') && /\/assets\/[A-Za-z0-9_-]+\.js/.test(text),
              }
            : {}),
        };
      } catch {
        return { path, status: null, unavailable: true };
      }
    }),
  );
  const allReads = checks.every((row) => row.status === 200 && !row.basicAuth && !row.redirect);
  const health = checks.find((row) => row.path === '/api/health');
  const status = checks.find((row) => row.path === '/api/production/status');
  const legal = checks.find((row) => row.path === '/api/legal/documents');
  const httpReady =
    allReads &&
    health.healthy &&
    status.commercial &&
    status.publicRegistrationEnabled &&
    status.paymentsDisabled &&
    legal.approvedLegal &&
    checks
      .filter((row) => ['/login', '/registro'].includes(row.path))
      .every((row) => row.applicationPage);
  return {
    checkedAt: new Date().toISOString(),
    origin: COMMERCIAL_APP_ORIGIN,
    readOnly: true,
    requests: paths.length,
    trackingRequests: 0,
    remoteWrites: 0,
    legalVersion: APPROVED_LEGAL_VERSION,
    checks,
    httpReady: Boolean(httpReady),
    registrationSubmitted: false,
    realAccountJourneyTested: false,
    next: httpReady
      ? 'Verify the authorized account journey and obtain opening approval before enabling landing links.'
      : 'Keep landing access closed; do not enable links to unavailable or restricted application routes.',
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let browser;
  try {
    let fetcher = fetch;
    if (process.argv.includes('--browser')) {
      const { chromium } = await import('@playwright/test');
      browser = await chromium.launch({ channel: 'msedge', headless: true });
      const context = await browser.newContext({
        serviceWorkers: 'block',
        ignoreHTTPSErrors: false,
      });
      let queue = Promise.resolve();
      fetcher = (url) => {
        const read = queue.then(async () => {
          const page = await context.newPage();
          // Only the exact top-level GET is allowed. No SPA assets, challenge calls,
          // redirects, form submissions or external hosts run during the probe.
          await page.route('**/*', (route) => {
            const request = route.request();
            return request.method() === 'GET' &&
              request.isNavigationRequest() &&
              !request.redirectedFrom() &&
              request.url() === url
              ? route.continue()
              : route.abort();
          });
          try {
            const response = await page.goto(url, {
              waitUntil: 'domcontentloaded',
              timeout: 20000,
            });
            await response.finished();
            return new Response(await response.body(), {
              status: response.status(),
              headers: response.headers(),
            });
          } finally {
            await page.close();
          }
        });
        queue = read.then(
          () => undefined,
          () => undefined,
        );
        return read;
      };
    }
    const report = await probeCommercialOpening(fetcher);
    report.transport = browser
      ? 'Edge, strict HTTPS verification'
      : 'Node, strict HTTPS verification';
    console.log(JSON.stringify(report, null, 2));
    if (!report.httpReady) process.exitCode = 2;
  } finally {
    await browser?.close();
  }
}
