import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectStagingConfig } from './lib/staging.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const privateFile = '.dev.vars.staging';
const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
const ignored = git(['check-ignore', '--quiet', privateFile]);
const tracked = git(['ls-files', '--error-unmatch', privateFile]);
const safeGit = ignored.status === 0 && tracked.status === 1;
const config = JSON.parse(
  readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'),
);
const configuration = inspectStagingConfig(config, process.env);
let keys = {};
let readable = false;
try {
  // parseEnv is a data parser: this file is never sourced or executed.
  keys = parseEnv(readFileSync(new URL('../' + privateFile, import.meta.url), 'utf8'));
  readable = true;
} catch {
  // Do not print parsing errors or file contents: they can contain secrets.
}
const names = ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'];
const state = Object.fromEntries(
  names.map((name) => {
    const value = keys[name] || '';
    const testKey = /^[123]x0+(?:AA|AB|BB|FF)$/i.test(value);
    const formatValid =
      /^[A-Za-z0-9_-]{20,200}$/.test(value) &&
      !testKey &&
      !/REEMPLAZAR|PLACEHOLDER|CLAVE_PUBLICA|SECRETO_LOCAL/i.test(value);
    return [name, { present: Boolean(value), formatValid, testKey }];
  }),
);
const localFormatValid = readable && names.every((name) => state[name].formatValid);
console.log(
  JSON.stringify(
    {
      localFile: privateFile,
      gitIgnoredAndUntracked: safeGit,
      configurationSafe: configuration.unsafe.length === 0,
      expectedHostname: new URL(config.vars.APP_ORIGIN).hostname,
      keys: state,
      localFormatValid,
      checkedWithCloudflare: false,
      readyToDeploy: false,
      note: 'Solo comprobación local de presencia/formato y exclusión de Git. No valida que las claves pertenezcan al widget ni sube secretos.',
    },
    null,
    2,
  ),
);
process.exitCode = safeGit && localFormatValid && configuration.unsafe.length === 0 ? 0 : 1;
