import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sendAuthMail } from '../server/config.ts';
import { allowedStagingEmail, restrictedStaging } from '../server/staging-access.ts';
import { inspectStagingConfig } from './lib/staging.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const config = JSON.parse(
  readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'),
);
const privateFile = '.dev.vars.staging';
const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
const ignored =
  git(['check-ignore', '--quiet', privateFile]).status === 0 &&
  git(['ls-files', '--error-unmatch', privateFile]).status === 1;
let local = {};
try {
  local = parseEnv(readFileSync(new URL('../' + privateFile, import.meta.url), 'utf8'));
} catch {
  // Do not display parsing errors or file content.
}
const env = {
  ...config.vars,
  EMAIL_API_URL: local.EMAIL_API_URL,
  EMAIL_API_TOKEN: local.EMAIL_API_TOKEN,
  EMAIL_FROM: local.EMAIL_FROM,
  STAGING_ALLOWED_EMAIL: local.STAGING_ALLOWED_EMAIL,
};
const allowedEmail = allowedStagingEmail(env);
const report = {
  gitIgnoredAndUntracked: ignored,
  configurationSafe: inspectStagingConfig(config, process.env).unsafe.length === 0,
  restrictedStaging: restrictedStaging(env),
  ownerEmailConfigured: Boolean(allowedEmail),
  resendEndpoint: env.EMAIL_API_URL === 'https://api.resend.com/emails',
  tokenPresent: Boolean(env.EMAIL_API_TOKEN?.trim()),
  testSender: /^(?:[^<>\r\n]*<)?onboarding@resend[.]dev>?$/i.test(env.EMAIL_FROM || ''),
  networkAttempted: false,
  providerAccepted: false,
  inboxDeliveryConfirmed: false,
  authFlowRealEndToEndVerified: false,
  readyToDeploy: false,
};
const valid =
  report.gitIgnoredAndUntracked &&
  report.configurationSafe &&
  report.restrictedStaging &&
  report.ownerEmailConfigured &&
  report.resendEndpoint &&
  report.tokenPresent &&
  report.testSender;
if (valid && process.argv.includes('--send-test')) {
  report.networkAttempted = true;
  try {
    await sendAuthMail(
      env,
      allowedEmail,
      config.vars.APP_ORIGIN + '/verificar-correo?synthetic-test=1',
      'RutaNova staging: prueba técnica; enlace sintético SIN validez',
    );
    report.providerAccepted = true;
  } catch {
    // Never print fetch errors, provider bodies, token, recipient or links.
    report.error =
      'No se confirmó la aceptación por Resend. Revisar configuración y Logs sin compartir claves.';
  }
}
console.log(JSON.stringify(report, null, 2));
process.exitCode =
  valid && (!process.argv.includes('--send-test') || report.providerAccepted) ? 0 : 1;
