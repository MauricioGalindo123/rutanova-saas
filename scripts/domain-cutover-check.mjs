import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { inspectLandingConfig } from './landing-check.mjs';
import { inspectProductionConfig } from './production-check.mjs';

export const DOMAIN_CUTOVER_TARGET = Object.freeze({
  account: '43eac60afc061c365125e19982232791',
  root: 'https://rutanovasaas.com',
  app: 'https://app.rutanovasaas.com',
  databaseId: '4fac7878-7ac7-4d63-bda7-37118f4188de',
});
const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
export function domainCutoverPreparationReport() {
  const landing = read('wrangler.landing.domain.json');
  const app = read('wrangler.production.domain.json');
  const baselineLanding = read('wrangler.landing.json');
  const baselineApp = read('wrangler.production.json');
  const landingConfig = inspectLandingConfig(landing, {}, { customDomain: true });
  const appConfig = inspectProductionConfig(app, {
    customDomain: true,
    expectedDatabaseId: DOMAIN_CUTOVER_TARGET.databaseId,
  });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const expectedLanding = {
    ...baselineLanding,
    routes: [
      { pattern: 'rutanovasaas.com', custom_domain: true },
      { pattern: 'rutanova.org.pe', custom_domain: true },
    ],
    vars: { ...baselineLanding.vars, PUBLIC_ORIGIN: DOMAIN_CUTOVER_TARGET.root },
  };
  const expectedApp = {
    ...baselineApp,
    workers_dev: true,
    routes: [
      { pattern: 'app.rutanovasaas.com', custom_domain: true },
      { pattern: 'app.rutanova.org.pe', custom_domain: true },
    ],
    vars: {
      ...baselineApp.vars,
      APP_ORIGIN: DOMAIN_CUTOVER_TARGET.app,
      BETTER_AUTH_URL: DOMAIN_CUTOVER_TARGET.app,
    },
  };
  const onlyPlannedChanges = same(landing, expectedLanding) && same(app, expectedApp);
  return {
    localOnly: true,
    safe: landingConfig.safe && appConfig.safe && onlyPlannedChanges,
    landingConfig,
    appConfig,
    onlyPlannedChanges,
    target: DOMAIN_CUTOVER_TARGET,
    configurationFiles: ['wrangler.landing.domain.json', 'wrangler.production.domain.json'],
    defaultConfigurationsChanged: false,
    mode: app.vars.PRODUCTION_RELEASE_MODE,
    plannedFormOrigin: DOMAIN_CUTOVER_TARGET.app + '/form/{slug}',
    requiresSeparateRemoteAuthorizations: [
      'Create the Free zone only if absent, then read its assigned nameservers.',
      'Associate the apex hostname with the existing public Worker; preserve DNS/mail records.',
      'Associate app hostname with the existing locked application; preserve D1 and secrets.',
      'Add app hostname to the existing commercial Turnstile widget, preserving workers.dev.',
      'Upload reviewed code/origins as inactive candidates, then authorize traffic separately.',
      'Approve legal/email gates and owner-only HTTPS verification before any beta opening.',
    ],
    remoteChanges: false,
    readyToDeploy: false,
    generalRegistrationOpen: false,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 2) throw Error('DOMAIN_CHECK_IS_LOCAL_ONLY');
  const report = domainCutoverPreparationReport();
  console.log(JSON.stringify(report, null, 2));
  if (!report.safe) process.exitCode = 1;
}
