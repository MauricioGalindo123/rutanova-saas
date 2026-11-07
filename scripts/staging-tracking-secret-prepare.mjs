import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareTrackingSecret } from './lib/tracking-secret-plan.mjs';
if (process.argv.length !== 2) throw Error('PREPARATION_ONLY_NO_UPLOAD_OPTION');
const root = fileURLToPath(new URL('..', import.meta.url));
const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
try {
  const config = JSON.parse(
    readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'),
  );
  const vars = parseEnv(readFileSync(new URL('../.dev.vars.staging', import.meta.url), 'utf8'));
  const plan = prepareTrackingSecret(
    config,
    vars,
    {
      ignored: git(['check-ignore', '--quiet', '.dev.vars.staging']).status === 0,
      untracked: git(['ls-files', '--error-unmatch', '.dev.vars.staging']).status === 1,
    },
    process.env,
  );
  const output = JSON.stringify(plan, null, 2);
  if (output.includes(vars.TRACKING_PERU_API_KEY.trim()))
    throw Error('PREPARATION_OUTPUT_REJECTED');
  console.log(output);
} catch (error) {
  console.error(
    /^TRACKING_SECRET_|^PREPARATION_/.test(error.message)
      ? error.message
      : 'TRACKING_SECRET_PREPARATION_FAILED',
  );
  process.exitCode = 1;
}
