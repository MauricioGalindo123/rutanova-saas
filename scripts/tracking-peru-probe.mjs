import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeTrackingPeru } from './lib/tracking-probe.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const live = args.includes('--live');
const allowed = ['--live', '--env-file', '.dev.vars', '.dev.vars.staging'];
if (args.some((arg) => !allowed.includes(arg))) throw new Error('PROBE_ARGUMENTS_INVALID');
const index = args.indexOf('--env-file');
const file = index === -1 ? '.dev.vars' : args[index + 1];
if (!['.dev.vars', '.dev.vars.staging'].includes(file)) throw new Error('PROBE_ENV_FILE_INVALID');
const git = (argv) => spawnSync('git', argv, { cwd: root, encoding: 'utf8', windowsHide: true });
const ignored = git(['check-ignore', '--quiet', file]).status === 0;
const untracked = git(['ls-files', '--error-unmatch', file]).status === 1;
let vars = {};
try {
  if (existsSync(resolve(root, file))) vars = parseEnv(readFileSync(resolve(root, file), 'utf8'));
} catch {
  console.error('PROBE_PRIVATE_FILE_UNREADABLE');
  process.exit(1);
}
const key = vars.TRACKING_PERU_API_KEY?.trim() || '';
const safety = {
  localFile: file,
  keyPresent: Boolean(key),
  gitIgnoredAndUntracked: ignored && untracked,
  viteSecretAliasesAbsent: !Object.entries(vars).some(
    ([name, value]) => name.startsWith('VITE_') && key && value.includes(key),
  ),
  cacheApproval: vars.LOGISTICS_CATALOG_CACHE_APPROVED === 'true',
  licenseReferencePresent: Boolean(vars.LOGISTICS_LICENSE_REFERENCE?.trim()),
};
if (!key || !ignored || !untracked || !safety.viteSecretAliasesAbsent) {
  console.log(JSON.stringify({ safety, live: false, requests: 0 }, null, 2));
  process.exit(1);
}
const report = live
  ? { safety, ...(await probeTrackingPeru(key)) }
  : {
      safety,
      live: false,
      requests: 0,
      note: 'Use --live for at most three authenticated read-only calls. No sync, catalogue storage, or Worker Secret upload.',
    };
const output = JSON.stringify(report, null, 2);
if (output.includes(key)) {
  console.error('PROBE_OUTPUT_REDACTED');
  process.exit(1);
}
if (live) {
  const folder = resolve(root, '.local-backups/tracking-peru-2026-11-06');
  mkdirSync(folder, { recursive: true });
  writeFileSync(resolve(folder, 'probe-report.json'), output + '\n');
}
console.log(output);
if (report.error) process.exitCode = 1;
