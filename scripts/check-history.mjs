import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
const git = (args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('No se pudo inspeccionar el historial Git.');
  return r.stdout;
};
const privateValues = [];
for (const file of ['.dev.vars', '.dev.vars.staging', '.env.demo.private']) {
  if (!existsSync(file)) continue;
  const values = parseEnv(readFileSync(file, 'utf8'));
  for (const name of [
    'BETTER_AUTH_SECRET',
    'TURNSTILE_SECRET_KEY',
    'EMAIL_API_TOKEN',
    'TRACKING_PERU_API_KEY',
    'STAGING_HTTP_PASSWORD',
    'STAGING_APP_TEST_PASSWORD',
    'STAGING_APP_TEST_PASSWORD_NEXT',
    'DEMO_SESSION_SECRET',
  ])
    if (values[name] && values[name].length >= 8) privateValues.push(values[name]);
}
const commits = git(['rev-list', '--all']).trim().split('\n').filter(Boolean);
const seen = new Set();
const findings = [];
const forbiddenPath =
  /(^|\/)(?:node_modules|\.wrangler|test-results|\.test-state)\/|(^|\/)(?:\.env(?:\.[^/]+)?|\.dev\.vars(?:\.[^/]+)?|[^/]+\.(?:db|sqlite|sqlite3))$/i;
const tokenPatterns = [
  /\bre_[A-Za-z0-9_-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{30,}\b/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
for (const commit of commits) {
  for (const entry of git(['ls-tree', '-r', commit]).trim().split('\n')) {
    const match = entry.match(/^\d+ blob ([a-f0-9]+)\t(.+)$/);
    if (!match) continue;
    const [, object, path] = match;
    if (forbiddenPath.test(path) && !path.endsWith('.example'))
      findings.push({ commit: commit.slice(0, 7), path, kind: 'archivo privado o estado local' });
    if (seen.has(object)) continue;
    seen.add(object);
    const contents = git(['show', object]);
    if (privateValues.some((value) => contents.includes(value)))
      findings.push({ commit: commit.slice(0, 7), path, kind: 'coincidencia de secreto local' });
    if (tokenPatterns.some((pattern) => pattern.test(contents)))
      findings.push({ commit: commit.slice(0, 7), path, kind: 'patrón de credencial' });
  }
}
// Never print a matched value, secret, or file content.
if (findings.length) {
  console.error(JSON.stringify({ safe: false, findings }, null, 2));
  process.exitCode = 1;
} else
  console.log(
    JSON.stringify({
      safe: true,
      commits: commits.length,
      uniqueBlobs: seen.size,
      checks:
        'Archivos privados, bases y estado local; patrones de tokens y claves privadas. Revisar también los cambios antes de publicar.',
    }),
  );
