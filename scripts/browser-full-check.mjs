import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const root = resolve(import.meta.dirname, '..');
const workflowOnly = process.argv.includes('--workflow-updates');
const operationsOnly = workflowOnly || process.argv.includes('--operations-only');
if (process.argv.slice(2).some((a) => !['--operations-only', '--workflow-updates'].includes(a)))
  throw Error('UNKNOWN_LOCAL_TEST_OPTION');
const folder = join(root, '.test-state', 'browser-' + randomUUID());
mkdirSync(folder, { recursive: true });
mkdirSync(join(root, '.local-backups'), { recursive: true });
const state = join(folder, 'state'),
  config = join(folder, 'wrangler.json'),
  viteConfig = join(folder, 'vite.config.mjs');
const env = {
  ...process.env,
  CI: 'true',
  WRANGLER_SEND_METRICS: 'false',
  NODE_USE_SYSTEM_CA: '1',
  CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  RUTANOVA_BASE_URL: 'http://127.0.0.1:5181',
  RUTANOVA_TEST_CONFIG: config,
  RUTANOVA_TEST_STATE: state,
};
writeFileSync(
  config,
  JSON.stringify({
    name: 'rutanova-browser-local',
    main: join(root, 'server/index.ts'),
    compatibility_date: '2026-10-28',
    compatibility_flags: ['nodejs_compat'],
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'rutanova-browser-db',
        database_id: '00000000-0000-0000-0000-000000000098',
        migrations_dir: join(root, 'migrations'),
      },
    ],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'rutanova-browser-local-files' }],
    vars: {
      ENVIRONMENT: 'development',
      RUTANOVA_COMMERCIAL_WHATSAPP: '51924868826',
      APP_ORIGIN: env.RUTANOVA_BASE_URL,
      BETTER_AUTH_URL: 'http://127.0.0.1:8793',
      BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
      TRACKING_PUBLIC_ENABLED: 'true',
    },
  }),
);
writeFileSync(
  viteConfig,
  "import base from '../../vite.config.ts';import{mergeConfig}from'vite';export default mergeConfig(base,{server:{host:'127.0.0.1',port:5181,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:8793',changeOrigin:false}}}});",
);
const children = [];
const report = {
  scope: workflowOnly ? 'workflow-updates' : operationsOnly ? 'operations' : 'full',
  localOnly: true,
  remoteServicesCreated: false,
  realEmailsSent: 0,
  checks: {},
};
let step = 'migrations';
function run(file, args) {
  const r = spawnSync(process.execPath, [file, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: file === 'scripts/browser-operations-check.mjs' ? 360_000 : 180_000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  if (r.status !== 0) {
    writeFileSync(join(folder, 'failure-output.txt'), r.stdout + '\n' + r.stderr);
    throw Error('LOCAL_BROWSER_CHECK_FAILED');
  }
}
function start(file, args) {
  const child = spawn(process.execPath, [file, ...args], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      out = (out + chunk.toString()).slice(-16000);
    });
  children.push({ child, output: () => out });
  return child;
}
async function ready(url) {
  for (let n = 0; n < 90; n++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1500) })).ok) return;
    } catch {}
    await delay(500);
  }
  throw Error('LOCAL_BROWSER_SERVER_TIMEOUT');
}
try {
  run('node_modules/wrangler/bin/wrangler.js', [
    'd1',
    'migrations',
    'apply',
    'rutanova-browser-db',
    '--local',
    '--config',
    config,
    '--persist-to',
    state,
  ]);
  step = 'servers';
  start('node_modules/wrangler/bin/wrangler.js', [
    'dev',
    '--config',
    config,
    '--persist-to',
    state,
    '--ip',
    '127.0.0.1',
    '--port',
    '8793',
  ]);
  start('node_modules/vite/bin/vite.js', ['--config', viteConfig]);
  await Promise.all([ready('http://127.0.0.1:8793/api/health'), ready(env.RUTANOVA_BASE_URL)]);
  for (const file of operationsOnly
    ? ['browser-operations-check.mjs']
    : [
        'browser-check.mjs',
        'browser-logistics-check.mjs',
        'browser-turnstile-check.mjs',
        'browser-delivery-cost-check.mjs',
        'browser-csv-catalog-check.mjs',
        'browser-direct-logistics-check.mjs',
        'browser-public-form-check.mjs',
        'browser-delivery-coverage-check.mjs',
        'browser-operations-check.mjs',
        'browser-workbook-check.mjs',
      ]) {
    step = file;
    run('scripts/' + file, workflowOnly ? ['--workflow-updates'] : []);
    report.checks[file] = 'passed';
  }
  report.passed = true;
} catch {
  report.passed = false;
  report.failedAt = step;
  process.exitCode = 1;
  for (const item of children)
    writeFileSync(join(folder, 'process-' + item.child.pid + '.txt'), item.output());
} finally {
  for (const { child } of children) {
    if (child.exitCode === null) {
      if (process.platform === 'win32')
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      else child.kill('SIGTERM');
    }
    child.stdout.destroy();
    child.stderr.destroy();
  }
}
writeFileSync(
  join(
    root,
    '.local-backups',
    workflowOnly
      ? 'browser-workflow-run-result.json'
      : operationsOnly
        ? 'browser-operations-run-result.json'
        : 'browser-full-result.json',
  ),
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
