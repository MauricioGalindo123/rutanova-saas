import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const config = JSON.parse(
  readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'),
);
const missing = [];
if (
  config.name !== 'rutanova-staging' ||
  config.d1_databases?.[0]?.database_name !== 'rutanova-staging-db' ||
  config.r2_buckets?.[0]?.bucket_name !== 'rutanova-staging-files'
)
  missing.push('Los recursos deben ser exclusivos de RutaNova staging.');
if (!config.d1_databases?.[0]?.database_id || /^0{8}-/.test(config.d1_databases[0].database_id))
  missing.push('Crear y registrar el ID real de D1 staging tras comprobar plan/cuotas.');
if (
  !/^https:\/\/rutanova-staging\.[a-z0-9-]+\.workers\.dev$/.test(config.vars?.APP_ORIGIN || '') ||
  config.vars.APP_ORIGIN !== config.vars.BETTER_AUTH_URL
)
  missing.push('Configurar el mismo origen HTTPS workers.dev real para app y Better Auth.');
if (config.vars.ENVIRONMENT !== 'production' || config.vars.RETENTION_MODE !== 'dry-run')
  missing.push('Mantener seguridad productiva y retención dry-run en staging.');
if (
  config.vars.LOGISTICS_CATALOG_CACHE_APPROVED !== 'true' ||
  !config.vars.LOGISTICS_LICENSE_REFERENCE?.trim()
)
  missing.push('Obtener autorización de catálogo y registrar su referencia antes de sincronizar.');
if (process.argv.includes('--remote') && missing.length === 0) {
  const cli = new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url);
  const options = {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
    env: { ...process.env, NODE_USE_SYSTEM_CA: '1', WRANGLER_SEND_METRICS: 'false' },
    timeout: 120000,
    maxBuffer: 1024 * 1024,
  };
  const result = spawnSync(
    process.execPath,
    [
      '--use-system-ca',
      cli.pathname.replace(/^\/([A-Z]:)/, '$1'),
      'secret',
      'list',
      '--config',
      'wrangler.staging.json',
    ],
    options,
  );
  if (result.status !== 0)
    missing.push(
      'No se pudo comprobar la cuenta/Worker staging. Iniciar sesión con Wrangler y revisar el destino.',
    );
  else {
    let secrets;
    try {
      const start = result.stdout.indexOf('[');
      secrets = JSON.parse(result.stdout.slice(start)).map((item) => item.name);
    } catch {
      missing.push('No se pudieron validar nombres de secretos remotos.');
    }
    for (const name of [
      'BETTER_AUTH_SECRET',
      'TRACKING_PERU_API_KEY',
      'TURNSTILE_SITE_KEY',
      'TURNSTILE_SECRET_KEY',
      'EMAIL_API_URL',
      'EMAIL_API_TOKEN',
      'EMAIL_FROM',
    ])
      if (
        secrets &&
        !secrets.includes(name) &&
        (!['TURNSTILE_SITE_KEY', 'EMAIL_API_URL', 'EMAIL_FROM'].includes(name) ||
          !config.vars[name])
      )
        missing.push('Configurar Worker Secret o variable pública apropiada ' + name + '.');
  }
  const query =
    "SELECT carrier_id,COUNT(*) AS n FROM agencies WHERE external_provider='tracking-peru' AND is_demo=0 AND active=1 GROUP BY carrier_id;";
  const db = spawnSync(
    process.execPath,
    [
      '--use-system-ca',
      cli.pathname.replace(/^\/([A-Z]:)/, '$1'),
      'd1',
      'execute',
      'rutanova-staging-db',
      '--remote',
      '--config',
      'wrangler.staging.json',
      '--json',
      '--command',
      query,
    ],
    options,
  );
  if (db.status !== 0) missing.push('No se pudo verificar D1 staging y sus migraciones.');
  else {
    try {
      const data = JSON.parse(db.stdout.slice(db.stdout.indexOf('[')));
      const rows = data.flatMap((item) => item.results || []);
      for (const carrier of ['shalom', 'marvisur'])
        if (!rows.some((row) => row.carrier_id === carrier && row.n > 0))
          missing.push('Sin catálogo real sincronizado y validado de ' + carrier + '.');
    } catch {
      missing.push('Respuesta inesperada al comprobar catálogo staging.');
    }
  }
}
console.log(
  JSON.stringify(
    {
      readyToDeploy: false,
      configurationPrepared: missing.length === 0,
      pending: missing,
      manualGates: [
        'Confirmar plan y cuotas sin activar facturación ni pagos.',
        'Validar correo real, Turnstile y selección real de agencias en staging aislado.',
        'Completar identidad y canal legal antes de recoger datos personales.',
        'No publicar mientras falten controles; no aplicar cambios sobre producción.',
      ],
    },
    null,
    2,
  ),
);
// Passing structure alone never certifies live credentials or approves a deployment.
if (missing.length) process.exitCode = 1;
