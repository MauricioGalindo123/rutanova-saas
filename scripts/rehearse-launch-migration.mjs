import assert from 'node:assert/strict';
import { createHash, timingSafeEqual } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// A deliberately fixed, local-only rehearsal. No Wrangler, fetch, dotenv or remote flags.
const workspace = resolve(import.meta.dirname, '..');
const expectedWorkspace = 'C:\\BD\\RutaNova-SaaS\\rutanova-saas';
const privateRoot = join(workspace, '.local-backups', 'staging-final-review-20261112');
const source = join(
  privateRoot,
  'migration-20261112-002',
  'after-restored-private-3c518b4e-4577-413b-ad15-f74c1e54dea6.sqlite',
);
const destination = join(privateRoot, 'launch-rehearsal-20261113-001');
const target = join(destination, 'launch-0013-copy.sqlite');
const migration = join(workspace, 'migrations', '0013_manual_subscriptions.sql');
const reportPath = join(workspace, 'docs', 'LAUNCH_MIGRATION_REHEARSAL_2026-11-13.md');
const args = process.argv.slice(2);
if (!args.length) {
  console.log(
    'Ensayo exclusivamente local preparado. Ejecutar con --local; no admite otros argumentos.',
  );
  process.exit(0);
}
if (args.length !== 1 || args[0] !== '--local') throw new Error('LOCAL_ONLY_ARGUMENTS_REQUIRED');
if (process.platform !== 'win32' || workspace.toLowerCase() !== expectedWorkspace.toLowerCase())
  throw new Error('WORKSPACE_REJECTED');
function inside(parent, child) {
  const rel = relative(parent, child);
  if (!rel || rel === '..' || rel.startsWith(`..\\`) || isAbsolute(rel))
    throw new Error('PATH_REJECTED');
}
function noLinks(path) {
  let cursor = path;
  for (;;) {
    if (lstatSync(cursor).isSymbolicLink()) throw new Error('LINK_REJECTED');
    if (resolve(cursor).toLowerCase() === workspace.toLowerCase()) break;
    const parent = dirname(cursor);
    if (parent === cursor) throw new Error('PATH_REJECTED');
    cursor = parent;
  }
  if (realpathSync(path).toLowerCase() !== resolve(path).toLowerCase())
    throw new Error('REALPATH_REJECTED');
}
function acl(path) {
  inside(privateRoot, path);
  noLinks(path);
  const result = spawnSync(
    'pwsh',
    [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      join(privateRoot, 'check-migration-acl.ps1'),
      '-Path',
      path,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
    },
  );
  if (result.status !== 0 || result.stdout.trim() !== 'PRIVATE_ACL_OK')
    throw new Error('PRIVATE_ACL_REJECTED');
}
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const equalHash = (a, b) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const quote = (name) => `"${name.replaceAll('"', '""')}"`;
const encode = (value) => {
  if (value === null) return ['null'];
  if (typeof value === 'bigint') return ['integer', value.toString()];
  if (value instanceof Uint8Array) return ['blob', Buffer.from(value).toString('base64')];
  return [typeof value, value];
};
function snapshot(db) {
  const tables = db
    .prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' ORDER BY name")
    .all();
  return tables.map(({ name, sql }) => {
    const statement = db.prepare(`SELECT * FROM ${quote(name)}`);
    statement.setReadBigInts(true);
    // Sorting a canonical representation hashes content without assuming row order.
    const rows = statement
      .all()
      .map((row) => JSON.stringify(Object.values(row).map(encode)))
      .sort();
    const digest = createHash('sha256');
    for (const row of rows)
      digest
        .update(String(Buffer.byteLength(row)))
        .update(':')
        .update(row);
    return {
      table: name,
      count: rows.length,
      sha256: digest.digest('hex'),
      schemaSha256: hash(sql || ''),
    };
  });
}
function checks(db) {
  const integrity = db.prepare('PRAGMA integrity_check').all();
  assert.deepEqual(
    integrity.map((r) => r.integrity_check),
    ['ok'],
    'INTEGRITY_REJECTED',
  );
  const foreign = db.prepare('PRAGMA foreign_key_check').all();
  assert.equal(foreign.length, 0, 'FOREIGN_KEYS_REJECTED');
  return { integrity: 'ok', foreignKeyViolations: 0 };
}
inside(workspace, source);
inside(workspace, destination);
inside(workspace, migration);
inside(workspace, reportPath);
noLinks(workspace);
noLinks(migration);
acl(source);
acl(dirname(source));
if (existsSync(`${source}-wal`) || existsSync(`${source}-shm`))
  throw new Error('SOURCE_SIDECAR_REJECTED');
if (existsSync(destination)) throw new Error('DESTINATION_EXISTS_NO_OVERWRITE');
const sourceBefore = hash(readFileSync(source));
const migrationSql = readFileSync(migration, 'utf8');
const migrationHash = hash(Buffer.from(migrationSql));
mkdirSync(destination);
acl(destination);
copyFileSync(source, target, constants.COPYFILE_EXCL);
acl(target);
assert.equal(hash(readFileSync(target)), sourceBefore, 'COPY_HASH_REJECTED');
const db = new DatabaseSync(target);
let result;
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE;');
  const beforeChecks = checks(db);
  const before = snapshot(db);
  const ledger = db
    .prepare('SELECT name FROM d1_migrations ORDER BY id')
    .all()
    .map((r) => r.name);
  assert.equal(ledger.length, 12, 'EXPECTED_TWELVE_MIGRATIONS');
  assert.deepEqual(
    ledger.map((name) => Number(name.slice(0, 4))),
    Array.from({ length: 12 }, (_, i) => i + 1),
    'LEDGER_REJECTED',
  );
  assert(
    !before.some(
      (t) => t.table === 'manual_plan_requests' || t.table === 'manual_subscription_periods',
    ),
    'SOURCE_ALREADY_HAS_0013',
  );
  const originalObjects = db
    .prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name')
    .all();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(migrationSql);
    const afterChecks = checks(db);
    const after = snapshot(db);
    const originalsAfter = after.filter((a) => before.some((b) => b.table === a.table));
    assert.deepEqual(originalsAfter, before, 'ORIGINAL_TABLE_CONTENT_OR_SCHEMA_CHANGED');
    for (const original of originalObjects) {
      const current = db
        .prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE type=? AND name=?')
        .get(original.type, original.name);
      assert.deepEqual(current, original, 'ORIGINAL_SCHEMA_OBJECT_CHANGED');
    }
    const additions = after.filter((a) => !before.some((b) => b.table === a.table));
    assert.deepEqual(additions.map((t) => t.table).sort(), [
      'manual_plan_requests',
      'manual_subscription_periods',
    ]);
    assert(
      additions.every((t) => t.count === 0),
      'NEW_TABLES_NOT_EMPTY',
    );
    db.exec('COMMIT');
    result = {
      localOnly: true,
      sourceUnchanged: true,
      sourceBefore,
      migrationSha256: migrationHash,
      beforeChecks,
      afterChecks,
      ledgerUnchanged: ledger,
      originalTables: before,
      originalTablesPreserved: originalsAfter.length,
      addedTables: additions,
      sqlArchiveReferenceSha256: '4d1a070588342ff0aeca05d000725fadc37d2fae0bd28a3a0423429be9725bed',
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
} finally {
  db.close();
}
acl(target);
acl(destination);
acl(source);
const sourceAfter = hash(readFileSync(source));
assert(equalHash(sourceBefore, sourceAfter), 'SOURCE_CHANGED');
assert.equal(hash(readFileSync(migration)), migrationHash, 'MIGRATION_CHANGED_DURING_REHEARSAL');
result.sourceAfter = sourceAfter;
result.targetAfter = hash(readFileSync(target));
writeFileSync(
  join(destination, 'rehearsal-sanitized.json'),
  `${JSON.stringify(result, null, 2)}\n`,
  { flag: 'wx' },
);
acl(join(destination, 'rehearsal-sanitized.json'));
const report = `# Ensayo local final de migración 0013 — 13/11/2026

Resultado: **APROBADO EN COPIA LOCAL**, sin conexión a Cloudflare, Wrangler ni Tracking Perú. No equivale a migración remota o aprobación del despliegue.

## Origen y protección

Se utilizó únicamente la SQLite privada restaurada del respaldo de RutaNova staging con esquema 0001–0012, dentro de la carpeta protegida de revisión del 12/11. La fuente no se abrió como base escribible: solo se leyó para copiar y calcular su hash. La copia nueva reside en \`.local-backups/staging-final-review-20261112/launch-rehearsal-20261113-001/\`, excluida de Git. El script rechaza enlaces, rutas fuera del workspace, sobrescrituras y argumentos distintos de \`--local\`, incluido \`--remote\`.

Se verificaron ACL de la fuente, su directorio y los archivos derivados: acceso permitido únicamente al usuario actual de Windows, SYSTEM y Administradores, sin ampliar permisos ni modificarlos. No se leyeron archivos de entorno. No se imprimieron filas, correos, teléfonos, credenciales, tokens, contenido de sesiones o imágenes.

| Comprobación | SHA-256 |
| --- | --- |
| SQLite fuente antes | ${result.sourceBefore} |
| SQLite fuente después | ${result.sourceAfter} |
| Migración 0013 final | ${result.migrationSha256} |
| SQLite derivada después | ${result.targetAfter} |
| SQL del respaldo previo, referencia suministrada por el principal | ${result.sqlArchiveReferenceSha256} |

El hash del SQL es una referencia de una verificación anterior; este ensayo no leyó ni volvió a verificar ese SQL. La igualdad de hashes de la SQLite fuente antes/después confirma que su contenido no cambió durante este ensayo.

## Verificaciones del esquema y datos

- \`integrity_check\`: ok antes y después.
- \`foreign_key_check\`: 0 incidencias antes y después.
- ${result.originalTablesPreserved} tablas originales conservan exactamente contenido, conteo y definición; también se conservaron todos los índices y triggers originales.
- Nuevas tablas \`manual_plan_requests\` y \`manual_subscription_periods\`: 0 registros cada una. Ningún pago, período o plan fue activado.
- Precios, suscripciones anteriores, empresas, usuarios, sesiones, pedidos, agencias, cuarentena, archivos/logos y demás tablas existentes conservan sus hashes. Una tabla vacía se conserva vacía; el ensayo no inventa datos para rellenarla.
- La aplicación del SQL ocurrió en una transacción exclusivamente en la copia SQLite. El ledger de esa copia se mantuvo deliberadamente en 0001–0012: el ensayo ejecuta el SQL de 0013 sin simular una escritura del ledger de Wrangler. La futura ejecución autorizada mediante el procedimiento D1 deberá registrar 0013 y verificar su ledger real.

La comparación detallada verificada, con conteos y hashes por tabla, se conserva exclusivamente en la evidencia privada protegida del ensayo dentro de \`.local-backups/\`. Este informe publicable no incluye conteos ni fingerprints de contenido de tablas individuales, incluidas cuentas, usuarios, sesiones y pedidos.

## Alcance de 0013

La migración es aditiva: dos tablas de cobros manuales, índices propios y guards de transiciones, snapshot, períodos, superadministración y renovación futura. No modifica las cuotas o triggers de envíos existentes. La primera vigencia futura sobre un plan anterior se rechaza; una renovación futura exige un período manual vigente del mismo plan. No importa agencias ni habilita Tracking Perú, cron, R2 o pagos automáticos.

## Siguientes autorizaciones independientes

1. Presentar este hash final, la suite final y un respaldo actualizado antes de solicitar autorización para aplicar exclusivamente 0013 a \`rutanova-staging-db\`, cuenta \`55dfd9d16af8272ce9a973331b648c83\`, UUID \`6d0ef446-60bf-4528-b14e-8b6d16dbcfd1\`. Revalidar destino y ledger antes de cualquier escritura remota.
2. Después de verificar D1, solicitar una autorización distinta para desplegar el Worker privado \`rutanova-staging\`, indicando commit, versión activa previa y recuperación. Mantener Basic Auth y restricciones del operador.

Este ensayo no modifica M&M Barber Supply, la landing pública ni el staging activo. El runbook completo está en [LAUNCH_RUNBOOK_2026-11-13.md](LAUNCH_RUNBOOK_2026-11-13.md).
`;
// Public report has aggregate verification and file hashes only. Per-table
// counts/content fingerprints stay exclusively in the ACL-protected JSON above.
writeFileSync(reportPath, report, { flag: 'wx' });
console.log(
  JSON.stringify({
    localOnly: true,
    sourceUnchanged: true,
    aclPrincipals: 3,
    integrity: 'ok',
    foreignKeyViolations: 0,
    originalTablesPreserved: result.originalTablesPreserved,
    addedTablesEmpty: true,
    migrationSha256: migrationHash,
    report: 'docs/LAUNCH_MIGRATION_REHEARSAL_2026-11-13.md',
  }),
);
