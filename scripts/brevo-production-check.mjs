import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';

export const BREVO_EMAIL_API_URL = 'https://api.brevo.com/v3/smtp/email';
export const BREVO_AUTHORIZED_TEST_EMAIL = 'rutanovasaas@gmail.com';
const root = fileURLToPath(new URL('..', import.meta.url));
const secretPath = '.local-backups/production-private/worker-secrets.json';

// This module is a Node-only maintenance command. Never import it from the frontend.
export function readBrevoProductionConfiguration({ configureUrl = false } = {}) {
  if (
    spawnSync('git', ['check-ignore', '--quiet', secretPath], { cwd: root, windowsHide: true })
      .status !== 0
  )
    throw Error('BREVO_PRIVATE_FILE_NOT_IGNORED');
  const secrets = JSON.parse(readFileSync(join(root, secretPath), 'utf8'));
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  if (
    config.name !== 'rutanova-app' ||
    config.account_id !== '43eac60afc061c365125e19982232791' ||
    config.vars.EMAIL_PROVIDER !== 'brevo' ||
    config.vars.PRODUCTION_RELEASE_MODE !== 'locked'
  )
    throw Error('BREVO_PRODUCTION_DESTINATION_REQUIRES_REVIEW');
  const token = secrets.EMAIL_API_TOKEN;
  if (
    typeof token !== 'string' ||
    token.length < 20 ||
    token.length > 2048 ||
    /[\s\x00-\x1f\x7f]/.test(token) ||
    /^(?:xsmtpsib|re_|Bearer\s)/i.test(token)
  )
    throw Error('BREVO_REST_API_KEY_REQUIRED');
  if (
    typeof secrets.EMAIL_FROM !== 'string' ||
    secrets.EMAIL_FROM.trim().toLowerCase() !== BREVO_AUTHORIZED_TEST_EMAIL
  )
    throw Error('BREVO_AUTHORIZED_SENDER_REQUIRED');
  let localUrlUpdated = false;
  if (secrets.EMAIL_API_URL !== BREVO_EMAIL_API_URL) {
    if (!configureUrl) throw Error('BREVO_EXACT_ENDPOINT_REQUIRED');
    secrets.EMAIL_API_URL = BREVO_EMAIL_API_URL;
    writeFileSync(join(root, secretPath), JSON.stringify(secrets, null, 2) + '\n');
    localUrlUpdated = true;
  }
  return { token, from: secrets.EMAIL_FROM, endpoint: secrets.EMAIL_API_URL, localUrlUpdated };
}

export async function checkBrevoProduction({ configureUrl = false, fetcher = fetch } = {}) {
  const local = readBrevoProductionConfiguration({ configureUrl });
  const report = {
    checkedAt: new Date().toISOString(),
    filePresent: true,
    fileIgnored: true,
    tokenPresent: true,
    smtpKeyRejected: true,
    exactEndpoint: true,
    authorizedSenderMatches: true,
    localUrlUpdated: local.localUrlUpdated,
    checkedWithBrevo: false,
    apiKeyAuthenticated: false,
    senderListed: false,
    senderActive: false,
    freePlanReported: null,
    sendingAllowanceSufficientForTwoTests: null,
    realEmailsAttempted: 0,
    secretValuesPrinted: false,
    cloudflareChanged: false,
    readyForControlledSend: false,
  };
  const get = async (path) => {
    const response = await fetcher('https://api.brevo.com/v3/' + path, {
      headers: { 'api-key': local.token, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  };
  const account = await get('account');
  report.accountHttpStatus = account.status;
  report.checkedWithBrevo = true;
  let accountReadScopeDenied = false;
  if (!account.ok || !account.data) {
    const message = typeof account.data?.message === 'string' ? account.data.message : '';
    const code = typeof account.data?.code === 'string' ? account.data.code : '';
    report.providerCode = /^[a-z_]{1,50}$/i.test(code) ? code : 'not_exposed';
    report.jsonErrorReceived = !!account.data;
    report.safeProviderMessage = message
      .replaceAll(local.token, '[private]')
      .replace(/(?:xkeysib|xsmtpsib)-[A-Za-z0-9._-]+/gi, '[private]')
      .slice(0, 600);
    accountReadScopeDenied =
      account.status === 403 && /not authorized for resource\s+["']?account/i.test(message);
    report.blockedReason = accountReadScopeDenied
      ? 'BREVO_ACCOUNT_READ_NOT_PERMITTED'
      : /\bIP\b|unrecogni[sz]ed|whitelist/i.test(message)
        ? 'BREVO_IP_NOT_AUTHORIZED'
        : /api.?key|key not found|invalid key/i.test(message)
          ? 'BREVO_API_KEY_AUTH_REJECTED'
          : 'BREVO_ACCOUNT_ACCESS_DENIED';
    if (report.blockedReason === 'BREVO_IP_NOT_AUTHORIZED') {
      const ip = message.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/)?.[0];
      writeFileSync(
        join(root, '.local-backups/production-private/BREVO_ACCESS_REVIEW.json'),
        JSON.stringify(
          {
            reason: report.blockedReason,
            providerReportedSourceIp: ip || null,
            apiKeyPrinted: false,
            action:
              'Owner must review and authorize the exact legitimate source in Brevo; do not disable IP protection globally.',
          },
          null,
          2,
        ) + '\n',
      );
    }
    if (!accountReadScopeDenied) return report;
  }
  report.apiKeyAuthenticated = account.ok;
  const plans = Array.isArray(account.data?.plan) ? account.data.plan : [];
  const free = plans.find((plan) => plan.type === 'free');
  report.freePlanReported = account.ok ? !!free : null;
  report.transactionalRelayEnabled = account.ok ? account.data.relay?.enabled === true : null;
  report.sendingAllowanceSufficientForTwoTests = account.ok
    ? !!free && typeof free.credits === 'number' && free.credits >= 2
    : null;
  const senders = await get('senders');
  report.sendersHttpStatus = senders.status;
  if (senders.ok && Array.isArray(senders.data?.senders)) {
    const match = senders.data.senders.find(
      (sender) =>
        String(sender.email || '')
          .trim()
          .toLowerCase() === BREVO_AUTHORIZED_TEST_EMAIL,
    );
    report.senderListed = !!match;
    report.senderActive = match?.active === true;
    report.apiKeyAuthenticated = true;
  }
  const senderReadScopeDenied =
    senders.status === 403 &&
    /not authorized for resource/i.test(String(senders.data?.message || ''));
  report.accountReadScopeDenied = accountReadScopeDenied;
  report.senderReadScopeDenied = senderReadScopeDenied;
  report.senderVerificationSource = report.senderActive
    ? 'provider_api'
    : senderReadScopeDenied
      ? 'owner_dashboard_confirmation'
      : 'not_confirmed';
  report.planVerificationSource = accountReadScopeDenied
    ? 'owner_selected_free_plan_not_visible_to_this_key'
    : 'provider_api';
  report.maxControlledEmailAttempts = 2;
  report.readyForControlledSend = accountReadScopeDenied
    ? report.senderActive || senderReadScopeDenied
    : report.apiKeyAuthenticated &&
      report.senderActive &&
      report.freePlanReported &&
      report.sendingAllowanceSufficientForTwoTests &&
      report.transactionalRelayEnabled;
  report.sendRequiredToValidateTransactionalPermission = accountReadScopeDenied;
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.slice(2).some((arg) => arg !== '--configure-local-url'))
      throw Error('BREVO_UNKNOWN_LOCAL_OPTION');
    const report = await checkBrevoProduction({
      configureUrl: process.argv.includes('--configure-local-url'),
    });
    writeFileSync(
      join(root, '.local-backups/production-private/BREVO_PREFLIGHT.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(JSON.stringify(report, null, 2));
    if (!report.readyForControlledSend) process.exitCode = 1;
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        code: /^BREVO_[A-Z_]+$/.test(error.message || '')
          ? error.message
          : 'BREVO_PREFLIGHT_REQUIRES_REVIEW',
        valuesPrinted: false,
        cloudflareChanged: false,
      }),
    );
    process.exitCode = 1;
  }
}
