export const STAGING_ACCOUNT_ID = '55dfd9d16af8272ce9a973331b648c83';
export const STAGING_WORKER = 'rutanova-staging';
export const STAGING_DATABASE = 'rutanova-staging-db';
export const STAGING_BUCKET = 'rutanova-staging-files';
export function inspectStagingConfig(config, environment = {}) {
  const unsafe = [],
    pending = [];
  if (
    config.account_id !== STAGING_ACCOUNT_ID ||
    (environment.CLOUDFLARE_ACCOUNT_ID && environment.CLOUDFLARE_ACCOUNT_ID !== STAGING_ACCOUNT_ID)
  )
    unsafe.push('La cuenta de destino no coincide con la cuenta verificada de RutaNova.');
  if (config.name !== STAGING_WORKER)
    unsafe.push('El Worker debe ser exclusivo de RutaNova staging.');
  if (
    config.d1_databases?.length !== 1 ||
    config.d1_databases[0].binding !== 'DB' ||
    config.d1_databases[0].database_name !== STAGING_DATABASE
  )
    unsafe.push('El binding D1 debe apuntar exclusivamente a rutanova-staging-db.');
  if (config.r2_buckets?.length || config.vars?.STAGING_FILES_MODE !== 'd1')
    unsafe.push('Staging debe usar logos en D1 sin activar R2.');
  if (config.assets?.run_worker_first !== true || config.vars?.STAGING_HTTP_GATE !== 'true')
    unsafe.push(
      'Todas las solicitudes staging deben pasar por el gate privado antes de assets/API.',
    );
  if (
    ![true, false].includes(config.workers_dev) ||
    config.preview_urls !== false ||
    config.route ||
    config.routes?.length ||
    (config.triggers?.crons?.length ?? 0) > 0
  )
    unsafe.push(
      'Staging exige workers_dev explícito, previews/rutas/cron deshabilitados y el gate total configurado.',
    );
  if (config.vars?.TRACKING_DIRECT_MODE === 'synthetic')
    unsafe.push('El modo sintético directo está prohibido en staging productivo.');
  if (config.vars?.ENVIRONMENT !== 'production' || config.vars?.RETENTION_MODE !== 'dry-run')
    unsafe.push('Staging exige controles productivos y retención dry-run.');
  for (const name of [
    'BETTER_AUTH_SECRET',
    'TURNSTILE_SECRET_KEY',
    'EMAIL_API_TOKEN',
    'STAGING_ALLOWED_EMAIL',
    'STAGING_HTTP_PASSWORD',
    'TRACKING_PERU_API_KEY',
    'TRACKING_DIRECT_AUTHORIZATION',
  ])
    if (Object.hasOwn(config.vars || {}, name))
      unsafe.push(
        'Los secretos deben quedar fuera de vars en la configuración pública: ' + name + '.',
      );
  if (config.vars?.STAGING_RESTRICTED !== 'true')
    unsafe.push('Staging debe permanecer restringido al correo del operador.');
  const origin = config.vars?.APP_ORIGIN;
  if (
    origin !== 'https://rutanova-staging.tiendamm.workers.dev' ||
    origin !== config.vars?.BETTER_AUTH_URL
  )
    unsafe.push(
      'Configurar el origen previsto de RutaNova, sin cambiar el subdominio compartido de la cuenta.',
    );
  if (
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(
      config.d1_databases?.[0]?.database_id || '',
    ) ||
    /^0{8}-/.test(config.d1_databases[0].database_id)
  )
    pending.push('Falta crear/asignar D1 exclusivo después de confirmar las condiciones de costo.');
  if (
    config.vars?.LOGISTICS_CATALOG_CACHE_APPROVED !== 'true' ||
    !config.vars?.LOGISTICS_LICENSE_REFERENCE?.trim()
  )
    pending.push('Obtener clave y autorización documentada del catálogo.');

  return { unsafe, pending };
}
export function verifyStagingDatabase(config, inventory) {
  const binding = config.d1_databases?.[0];
  return (
    Array.isArray(inventory) &&
    inventory.some((row) => row.uuid === binding?.database_id && row.name === STAGING_DATABASE)
  );
}
function parseJsonOutput(stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error('Respuesta JSON inesperada de Wrangler.');
  }
}
export async function checkRemoteStaging(config, run) {
  const pending = [];
  const inventory = await run(['d1', 'list', '--json']);
  if (inventory.status !== 0)
    return {
      pending: ['No se pudo comprobar el inventario D1 de la cuenta fijada.'],
      databaseVerified: false,
    };
  let rows;
  try {
    rows = parseJsonOutput(inventory.stdout);
  } catch {
    return {
      pending: ['Inventario D1 no verificable. No se ejecutó SQL.'],
      databaseVerified: false,
    };
  }
  if (!verifyStagingDatabase(config, rows))
    return {
      pending: ['El UUID D1 no corresponde al nombre exclusivo de staging. No se ejecutó SQL.'],
      databaseVerified: false,
    };
  const secrets = await run(['secret', 'list']);
  if (secrets.status !== 0)
    return {
      pending: ['Worker privado todavía no creado o no accesible. No se consultó su base.'],
      databaseVerified: true,
    };
  let names;
  try {
    names = parseJsonOutput(secrets.stdout).map((item) => item.name);
  } catch {
    return {
      pending: ['No se pudieron validar los nombres de secretos. No se ejecutó SQL.'],
      databaseVerified: true,
    };
  }
  for (const name of [
    'STAGING_ALLOWED_EMAIL',
    'STAGING_HTTP_PASSWORD',
    'BETTER_AUTH_SECRET',
    'TRACKING_PERU_API_KEY',
    'TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
    'EMAIL_API_URL',
    'EMAIL_API_TOKEN',
    'EMAIL_FROM',
  ]) {
    if (
      !names.includes(name) &&
      (!['TURNSTILE_SITE_KEY', 'EMAIL_API_URL', 'EMAIL_FROM'].includes(name) || !config.vars[name])
    )
      pending.push('Falta configurar ' + name + '.');
  }
  if (pending.length) return { pending, databaseVerified: true };
  const query =
    "SELECT carrier_id,COUNT(*) AS n FROM agencies WHERE external_provider='tracking-peru' AND is_demo=0 AND active=1 GROUP BY carrier_id;";
  const db = await run([
    'd1',
    'execute',
    STAGING_DATABASE,
    '--remote',
    '--json',
    '--command',
    query,
  ]);
  if (db.status !== 0)
    pending.push('No se pudieron comprobar las migraciones y el catálogo de staging.');
  else
    try {
      const data = parseJsonOutput(db.stdout).flatMap((item) => item.results || []);
      for (const carrier of ['shalom', 'marvisur'])
        if (!data.some((row) => row.carrier_id === carrier && row.n > 0))
          pending.push('Catálogo real pendiente de ' + carrier + '.');
    } catch {
      pending.push('Conteos D1 no verificables.');
    }
  return { pending, databaseVerified: true };
}
