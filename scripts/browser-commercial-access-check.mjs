import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { handlePublicLanding } from '../server/public-landing.ts';
import { productionFetch } from '../server/production-gate.ts';
import { legalPacket } from '../server/legal-documents.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

// Real local builds and entry gates; HTTP requests are intercepted, not deployed HTTPS evidence.
const root = resolve(import.meta.dirname, '..'),
  output = join(root, 'test-results/commercial-access');
const landing = 'https://rutanova.org.pe',
  app = 'https://app.rutanova.org.pe';
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
async function asset(directory, path) {
  assert.ok(
    /^\/(?:index\.html|assets\/[A-Za-z0-9_.-]+|favicon\.svg|rutanova-mapa-integrado\.webp)$/.test(
      path,
    ),
  );
  return new Response(await readFile(join(root, directory, path.slice(1))), {
    headers: { 'Content-Type': mime[extname(path)] },
  });
}
const env = {
  ENVIRONMENT: 'production',
  APP_ORIGIN: app,
  BETTER_AUTH_URL: app,
  BETTER_AUTH_SECRET: 'synthetic-independent-secret-used-only-for-local-browser-checks',
  PRODUCTION_RELEASE_MODE: 'commercial',
  PRODUCTION_PUBLIC_REGISTRATION: 'true',
  PRODUCTION_LEGAL_APPROVED: 'true',
  PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
  PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
  LEGAL_OPERATOR_NAME: 'Operador ficticio',
  LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
  LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
  PRODUCTION_EMAIL_APPROVED: 'true',
  EMAIL_PROVIDER: 'brevo',
  EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
  EMAIL_FROM: 'synthetic@example.test',
  EMAIL_API_TOKEN: 'synthetic-not-a-key',
  TURNSTILE_SITE_KEY: 'synthetic-site',
  TURNSTILE_SECRET_KEY: 'synthetic-secret',
  PRODUCTION_BETA_EMAILS: '["owner@example.test"]',
  PRODUCTION_LOGO_STORAGE: 'd1',
  PAID_SUBSCRIPTIONS_ENABLED: 'false',
  RETENTION_MODE: 'dry-run',
  REMINDERS_JOB_ENABLED: 'false',
  DB: { prepare: () => ({ first: async () => ({ purpose: 'rutanova-production-v1' }) }) },
};
const packet = await legalPacket(env);
const report = {
  localOnly: true,
  interceptedHttpsUrls: true,
  realHttpsProductionTest: false,
  realMessages: 0,
  remoteWrites: 0,
  cases: [],
  screenshots: [],
  errors: [],
};
let browser;
try {
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const width of [360, 390, 430, 1440])
    for (const phase of ['closed', 'open', 'unavailable']) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        serviceWorkers: 'block',
      });
      await context.route('**/*', async (route) => {
        const raw = route.request(),
          url = new URL(raw.url());
        if (url.origin === 'https://challenges.cloudflare.com')
          return route.fulfill({
            contentType: 'text/javascript',
            body: 'window.turnstile={render:function(n,o){queueMicrotask(()=>o.callback("synthetic-token"));return "synthetic-widget"},remove:function(){}};',
          });
        if (![landing, app].includes(url.origin)) {
          report.errors.push('EXTERNAL_REQUEST_BLOCKED');
          return route.abort();
        }
        assert.equal(raw.method(), 'GET', 'Browser link check must not submit accounts');
        const request = new Request(url),
          response =
            url.origin === landing
              ? phase === 'unavailable' && url.pathname === '/api/site-config'
                ? Response.json({ error: 'Synthetic temporary failure' }, { status: 503 })
                : await handlePublicLanding(request, {
                    ENVIRONMENT: 'production',
                    PUBLIC_ORIGIN: landing,
                    PUBLIC_APP_ACCESS: phase === 'open' ? 'open' : 'closed',
                    ASSETS: { fetch: (r) => asset('dist-landing', new URL(r.url).pathname) },
                  })
              : await productionFetch(request, env, {}, async (r) => {
                  const path = new URL(r.url).pathname;
                  if (path === '/api/me')
                    return Response.json({ error: 'Inicia sesión' }, { status: 401 });
                  if (path === '/api/production/status')
                    return Response.json({
                      commercial: true,
                      beta: false,
                      publicRegistrationEnabled: true,
                      paymentsEnabled: false,
                      turnstileSiteKey: 'synthetic-site',
                    });
                  if (path === '/api/legal/config')
                    return Response.json({
                      production: true,
                      configured: true,
                      consentVersion: packet.version,
                      operator: {
                        name: packet.operator.name,
                        address: packet.operator.address,
                        contactEmail: packet.operator.email,
                      },
                    });
                  if (path.startsWith('/api/'))
                    return Response.json({ error: 'Unexpected synthetic route' }, { status: 404 });
                  return asset('dist-production', path);
                });
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      });
      const page = await context.newPage();
      page.on('pageerror', () => report.errors.push('PAGE_ERROR'));
      await page.goto(landing);
      await expect(page.locator('.plans-grid article')).toHaveCount(3);
      await expect(
        page.getByRole('img', { name: 'Mapa de rutas de envíos de RutaNova en Perú' }),
      ).toBeVisible();
      const login = page.getByRole('link', { name: 'Iniciar sesión', exact: true });
      if (phase === 'open') {
        await expect(login).toHaveAttribute('href', app + '/login');
        await expect(
          page.locator('.nav-actions a').filter({ hasText: 'Registrarse' }),
        ).toHaveAttribute('href', app + '/registro');
        await expect(page.locator('.hero-actions a').first()).toHaveText('Comenzar ahora');
        await expect(
          page.getByRole('link', { name: 'Crear cuenta gratis', exact: true }),
        ).toHaveAttribute('href', app + '/registro');
        assert.equal(await page.locator('a[href^="https://app.rutanova.org.pe"]').count(), 6);
      } else {
        await expect(login).toHaveAttribute('aria-disabled', 'true');
        assert.equal(await page.locator('a[href^="https://app.rutanova.org.pe"]').count(), 0);
        assert.equal(await page.locator('[role="link"][aria-disabled="true"]').count(), 6);
      }
      assert.equal(await page.locator('a[href^="https://wa.me/"]').count(), 2);
      assert.equal(
        await page
          .getByRole('link', { name: /Solicitar demo|Solicitar demostración|Consultar este plan/ })
          .count(),
        0,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      if ([390, 1440].includes(width) && phase !== 'unavailable') {
        const filename = width + '-' + phase + '.png';
        await page.screenshot({ path: join(output, filename) });
        report.screenshots.push(filename);
      }
      if (phase === 'open') {
        await login.click();
        await page.waitForURL(app + '/login');
        await expect(
          page.getByRole('heading', { name: 'Qué bueno tenerte de vuelta.' }),
        ).toBeVisible();
        await expect(page.locator('input[name="password"]')).toBeVisible();
        await page.goto(landing);
        await page.locator('.hero-actions a[href="' + app + '/registro"]').click();
        await page.waitForURL(app + '/registro');
        await expect(
          page.getByRole('heading', { name: 'Tu siguiente etapa empieza aquí.' }),
        ).toBeVisible();
        await expect(page.locator('[name="ruc"]')).not.toHaveAttribute('required');
        await expect(page.locator('[name="dpaAccepted"]')).toBeVisible();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
      }
      report.cases.push({
        width,
        phase,
        noHorizontalOverflow: true,
        exactCtas: true,
        whatsappPaidOnly: true,
        accountSubmitted: false,
      });
      await context.close();
    }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await browser?.close();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
