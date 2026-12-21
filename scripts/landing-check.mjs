import { readFile, readdir } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { PUBLIC_LANDING_ACCOUNT_ID, PUBLIC_LANDING_ORIGIN } from '../server/public-landing.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const accountId = PUBLIC_LANDING_ACCOUNT_ID;

export function inspectLandingConfig(
  config,
  environment = {},
  { customDomain = false, allowAppAccess = false } = {},
) {
  const unsafe = [];
  const allowed = new Set([
    '$schema',
    'name',
    'account_id',
    'main',
    'compatibility_date',
    'workers_dev',
    'preview_urls',
    'routes',
    'assets',
    'vars',
    'observability',
  ]);
  if (Object.keys(config).some((key) => !allowed.has(key)))
    unsafe.push('Configuración adicional no autorizada para el Worker público.');
  if (
    config.name !== 'rutanova-public' ||
    config.account_id !== accountId ||
    (environment.CLOUDFLARE_ACCOUNT_ID && environment.CLOUDFLARE_ACCOUNT_ID !== accountId) ||
    config.main !== 'server/public-entry.ts'
  )
    unsafe.push('Destino público no coincide con el propuesto.');
  if (
    config.workers_dev !== true ||
    config.preview_urls !== false ||
    !Array.isArray(config.routes) ||
    (customDomain
      ? JSON.stringify(config.routes) !==
        JSON.stringify([
          { pattern: 'rutanovasaas.com', custom_domain: true },
          { pattern: 'rutanova.org.pe', custom_domain: true },
        ])
      : config.routes.length)
  )
    unsafe.push('Exposición/rutas deben limitarse al workers.dev público propuesto.');
  if (
    config.assets?.directory !== './dist-landing' ||
    config.assets?.binding !== 'ASSETS' ||
    config.assets?.run_worker_first !== true ||
    config.assets?.not_found_handling !== 'none'
  )
    unsafe.push('Los assets deben pasar siempre por la allowlist, sin fallback SPA.');
  if (
    Object.keys(config.assets || {}).some(
      (key) => !['directory', 'binding', 'run_worker_first', 'not_found_handling'].includes(key),
    )
  )
    unsafe.push('Configuración de assets no autorizada.');
  if (
    config.vars?.PUBLIC_ORIGIN !==
      (customDomain ? 'https://rutanovasaas.com' : PUBLIC_LANDING_ORIGIN) ||
    config.vars?.ENVIRONMENT !== 'production' ||
    !['closed', ...(allowAppAccess ? ['open'] : [])].includes(config.vars?.PUBLIC_APP_ACCESS) ||
    Object.keys(config.vars || {}).some(
      (key) =>
        !['ENVIRONMENT', 'PUBLIC_ORIGIN', 'PUBLIC_APP_ACCESS', 'PUBLIC_LOGIN_ACCESS'].includes(key),
    ) ||
    (config.vars?.PUBLIC_LOGIN_ACCESS !== undefined &&
      !['true', 'false'].includes(config.vars.PUBLIC_LOGIN_ACCESS))
  )
    unsafe.push('Variables públicas inesperadas: no añadir secretos ni configuración SaaS.');
  if (
    config.observability?.enabled !== false ||
    Object.keys(config.observability || {}).length !== 1
  )
    unsafe.push('No activar logs remotos en esta preparación.');
  return { safe: unsafe.length === 0, unsafe };
}

async function filesUnder(folder) {
  const files = [];
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, item.name);
    if (item.isDirectory()) files.push(...(await filesUnder(path)));
    else if (item.isFile()) files.push(path);
    else throw new Error('LANDING_NON_REGULAR_OUTPUT');
  }
  return files;
}

export async function inspectLandingBuild(folder = join(root, 'dist-landing')) {
  const unsafe = [];
  let files;
  try {
    files = await filesUnder(folder);
  } catch {
    return {
      safe: false,
      unsafe: ['Falta construir el directorio público aislado.'],
      files: 0,
      mapUnchanged: false,
    };
  }
  let scripts = 0;
  const deniedMarkers = [
    '/api/auth/',
    '/api/me',
    '/api/admin',
    '/api/tenant',
    '/api/shipments',
    '/app/envios',
    'TRACKING_PERU_API_KEY',
    'STAGING_HTTP_PASSWORD',
    'STAGING_ALLOWED_EMAIL',
    'EMAIL_API_TOKEN',
    'TURNSTILE_SECRET_KEY',
    'BETTER_AUTH_SECRET',
    'rutanova-staging.tiendamm.workers.dev',
  ];
  for (const file of files) {
    const name = relative(folder, file).replaceAll('\\', '/');
    if (
      !/^(?:index\.html|favicon\.svg|rutanova-mapa-integrado\.webp|assets\/[A-Za-z0-9_-]{1,180}\.(?:js|css|woff2?))$/.test(
        name,
      )
    )
      unsafe.push('Asset no permitido: ' + name);
    if (/\.(?:html|js|css|svg)$/.test(name)) {
      const publicSource = await readFile(file, 'utf8');
      if (
        ['tiendamm.workers.dev', '55dfd9d16af8272ce9a973331b648c83'].some((marker) =>
          publicSource.includes(marker),
        )
      )
        unsafe.push('El build público referencia una cuenta u origen anterior: ' + name);
    }
    if (name.endsWith('.js')) {
      scripts++;
      const source = await readFile(file, 'utf8');
      if (deniedMarkers.some((marker) => source.includes(marker)))
        unsafe.push('El bundle público contiene una referencia privada: ' + name);
    }
  }
  if (!scripts) unsafe.push('Falta el JavaScript de la entrada pública.');
  try {
    const html = await readFile(join(folder, 'index.html'), 'utf8');
    if (
      html.includes('/src/main.tsx') ||
      !/src="\/assets\/[A-Za-z0-9_-]+\.js"/.test(html) ||
      /<script[^>]*src=["']https?:/i.test(html)
    )
      unsafe.push('Entrada HTML pública no aislada.');
  } catch {
    unsafe.push('Falta el HTML público.');
  }
  let mapUnchanged = false;
  try {
    const original = await readFile(join(root, 'public/rutanova-mapa-integrado.webp'));
    const copied = await readFile(join(folder, 'rutanova-mapa-integrado.webp'));
    const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
    mapUnchanged = hash(original) === hash(copied);
  } catch {
    /* Missing map is a build failure. */
  }
  if (!mapUnchanged) unsafe.push('El mapa original falta o cambió en el build público.');
  return { safe: unsafe.length === 0, unsafe, files: files.length, mapUnchanged };
}

export async function landingPreparationReport() {
  const config = JSON.parse(await readFile(join(root, 'wrangler.landing.json'), 'utf8'));
  return {
    worker: config.name,
    account: config.account_id,
    origin: PUBLIC_LANDING_ORIGIN,
    configuration: inspectLandingConfig(config, process.env),
    build: await inspectLandingBuild(),
    remoteResourcesChanged: false,
    readyToDeploy: false,
    configuredAccountIsolatedFromLegacyProject: true,
    remoteAccountVerified: false,
    accountQuotaShared: true,
    accountQuotaScope: 'Resources within the exclusive RutaNova account only',
    pending: [
      'Autorizar Wrangler en la cuenta exclusiva; verificar subdominio, plan gratuito, cuotas e inventario antes de crear recursos.',
      'Obtener autorización del propietario para crear y desplegar este Worker público independiente.',
      'Mantener el staging administrativo privado; este build no publica registro, login ni formularios.',
      'Completar/revisar la información legal del operador antes del uso comercial.',
    ],
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const report = await landingPreparationReport();
  console.log(JSON.stringify(report, null, 2));
  if (!report.configuration.safe || !report.build.safe) process.exitCode = 1;
}
