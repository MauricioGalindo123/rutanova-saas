import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { inspectStagingConfig, checkRemoteStaging } from './lib/staging.mjs';
const config = JSON.parse(
  readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'),
);
const status = inspectStagingConfig(config, process.env);
let remote;
const hasDatabase = !status.pending.some((value) => value.startsWith('Falta crear/asignar D1'));
if (process.argv.includes('--remote') && status.unsafe.length === 0 && hasDatabase) {
  const cli = new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url);
  remote = await checkRemoteStaging(config, (args) =>
    spawnSync(
      process.execPath,
      [
        '--use-system-ca',
        cli.pathname.replace(/^\/([A-Z]:)/, '$1'),
        ...args,
        '--config',
        'wrangler.staging.json',
      ],
      {
        cwd: new URL('..', import.meta.url),
        encoding: 'utf8',
        env: { ...process.env, NODE_USE_SYSTEM_CA: '1', WRANGLER_SEND_METRICS: 'false' },
        timeout: 120000,
        maxBuffer: 1024 * 1024,
      },
    ),
  );
}
console.log(
  JSON.stringify(
    {
      readyToDeploy: false,
      readyForPublicCustomers: false,
      privateGateConfigured:
        config.vars.STAGING_HTTP_GATE === 'true' && config.assets.run_worker_first === true,
      note: 'La comprobación no autoriza despliegues; el ensayo privado requiere revisión y autorización del propietario.',
      configurationSafe: status.unsafe.length === 0,
      accountPinned: config.account_id,
      exposureDisabled: config.workers_dev === false && config.preview_urls === false,
      workersDevProtected: config.workers_dev === true && config.vars.STAGING_HTTP_GATE === 'true',
      unsafe: status.unsafe,
      pending: [...status.pending, ...(remote?.pending || [])],
      remoteDatabaseVerified: remote?.databaseVerified ?? null,
      manualGates: [
        'Confirmar plan/costos antes de crear recursos; no activar R2 ni contratar servicios.',
        'Configurar correo, Turnstile, catálogo autorizado y canal legal.',
        'No habilitar rutas públicas mientras falten controles.',
      ],
    },
    null,
    2,
  ),
);
process.exitCode = 1; // Preparation and an absent subscription approval never certify deployment readiness.
