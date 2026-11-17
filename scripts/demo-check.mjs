import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export async function demoPreparationReport() {
  const root = new URL('..', import.meta.url),
    c = JSON.parse(await readFile(new URL('wrangler.demo.json', root), 'utf8'));
  const errors = [];
  if (
    c.name !== 'rutanova-demo' ||
    c.main !== 'server/demo-entry.ts' ||
    c.workers_dev !== false ||
    c.preview_urls !== false ||
    c.routes?.length ||
    c.r2_buckets?.length ||
    c.services?.length ||
    c.triggers?.crons?.length
  )
    errors.push('DEMO_ISOLATION_POLICY');
  if (
    c.d1_databases?.length !== 1 ||
    c.d1_databases[0].binding !== 'DEMO_DB' ||
    c.d1_databases[0].database_name !== 'rutanova-demo-db' ||
    c.d1_databases[0].migrations_dir !== 'migrations-demo'
  )
    errors.push('DEMO_DATABASE_POLICY');
  if (
    c.account_id === '55dfd9d16af8272ce9a973331b648c83' ||
    c.d1_databases?.[0]?.database_id === '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1'
  )
    errors.push('DEMO_NEEDS_EXCLUSIVE_ACCOUNT');
  if (c.vars?.DEMO_ENABLED !== 'false' || c.vars?.ENVIRONMENT !== 'production')
    errors.push('DEMO_MUST_REMAIN_DISABLED');
  if (
    Object.keys(c.vars || {}).some(
      (k) => !['ENVIRONMENT', 'DEMO_ENABLED', 'DEMO_ORIGIN'].includes(k),
    )
  )
    errors.push('DEMO_PUBLIC_VARS_POLICY');
  const files = [];
  async function scan(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await scan(path);
      else files.push(path);
    }
  }
  try {
    await scan(new URL('dist-demo/', root));
  } catch {}
  const unsafe = [];
  for (const p of files) {
    if (p.pathname.endsWith('.map')) unsafe.push('SOURCE_MAP_IN_DEMO');
    if (/\.js$/.test(p.pathname)) {
      const text = await readFile(p, 'utf8');
      if (
        /\/api\/(?:auth|admin|shipments|exports)|STAGING_HTTP_PASSWORD|BETTER_AUTH_SECRET|TRACKING_PERU_API_KEY/.test(
          text,
        )
      )
        unsafe.push('PRIVATE_CODE_IN_DEMO');
    }
  }
  return {
    localOnly: true,
    worker: c.name,
    configurationSafe: !errors.length,
    errors,
    build: {
      present: files.length > 0,
      safe: files.length > 0 && !unsafe.length,
      files: files.length,
      unsafe,
    },
    destinationAssigned: Boolean(
      c.account_id && c.d1_databases?.[0]?.database_id && c.vars?.DEMO_ORIGIN,
    ),
    requiresExclusiveAccount: true,
    readyToDeploy: false,
    remoteResourcesChanged: false,
    pending: [
      'Revalidate the exclusive account, existing demo D1 and active Worker before remote changes; do not recreate or remigrate existing resources',
      'Verify the dedicated Turnstile widget and independent private demo secrets without printing them',
      'Separate authorization is required for invitations, schema changes or a new release deployment; this preparation config remains disabled',
      'Real positive Turnstile and physical mobile verification after authorized deployment',
    ],
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await demoPreparationReport();
  console.log(JSON.stringify(r, null, 2));
  if (!r.configurationSafe) process.exitCode = 1;
}
