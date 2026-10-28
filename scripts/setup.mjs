import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

if (!existsSync('.dev.vars')) {
  writeFileSync(
    '.dev.vars',
    `BETTER_AUTH_SECRET=${randomBytes(48).toString('hex')}\nBETTER_AUTH_URL=http://localhost:8787\nAPP_ORIGIN=http://localhost:5180\nENVIRONMENT=development\n`,
    { mode: 0o600, flag: 'wx' },
  );
  console.log('Configuración local creada con un secreto aleatorio.');
}
// Wrangler validates the assets directory even when Vite serves the UI locally.
mkdirSync('dist', { recursive: true });
const result = spawnSync(
  process.execPath,
  ['node_modules/wrangler/bin/wrangler.js', 'd1', 'migrations', 'apply', 'rutanova-db', '--local'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || '1',
      WRANGLER_SEND_METRICS: 'false',
    },
  },
);
process.exitCode = result.status ?? 1;
