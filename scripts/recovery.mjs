import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { access, copyFile, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative, join, dirname, isAbsolute, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const format = 'rutanova-local-recovery-v1';
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function destinationGuard(path) {
  const rel = relative(projectRoot, resolve(path));
  if (
    !rel ||
    (!rel.startsWith('..' + sep) && !isAbsolute(rel) && rel.split(sep)[0] !== '.local-backups')
  )
    throw new Error(
      'Dentro del proyecto solo se admiten destinos en .local-backups; nunca public, dist ni código.',
    );
}
const sha = async (path) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};
const exists = async (path) =>
  access(path).then(
    () => true,
    () => false,
  );
function child(root, name) {
  if (
    typeof name !== 'string' ||
    !name ||
    name.includes('\\') ||
    isAbsolute(name) ||
    name.includes(':') ||
    name
      .split('/')
      .some(
        (part) => /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      ) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('Ruta de objeto inválida.');
  const out = resolve(root, name);
  const rel = relative(resolve(root), out);
  if (rel.startsWith('..' + sep) || rel === '..' || isAbsolute(rel))
    throw new Error('La ruta sale de la copia.');
  return out;
}
async function checkedFile(root, name) {
  const path = child(root, name);
  let cursor = resolve(root);
  for (const part of name.split('/')) {
    cursor = join(cursor, part);
    if ((await lstat(cursor)).isSymbolicLink())
      throw new Error('No se admiten enlaces simbólicos en respaldos.');
  }
  return path;
}
async function files(root, prefix = '') {
  const output = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const name = prefix ? prefix + '/' + entry.name : entry.name;
    const stat = await lstat(join(root, name));
    if (stat.isSymbolicLink()) throw new Error('No se admiten enlaces simbólicos en respaldos.');
    if (stat.isDirectory()) output.push(...(await files(root, name)));
    else if (stat.isFile()) output.push(name);
    else throw new Error('Tipo de archivo no admitido.');
  }
  return output.sort();
}
export function inspectDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok')
      throw new Error('La comprobación SQLite falló.');
    const foreign = db.prepare('PRAGMA foreign_key_check').all();
    if (foreign.length) throw new Error('La base tiene relaciones inválidas.');
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
    const counts = Object.fromEntries(
      tables.map(({ name }) => [
        name,
        Number(
          db.prepare('SELECT COUNT(*) AS count FROM "' + name.replaceAll('"', '""') + '"').get()
            .count,
        ),
      ]),
    );
    const logos = tables.some((row) => row.name === 'tenants')
      ? db
          .prepare('SELECT logo_key AS key FROM tenants WHERE logo_key IS NOT NULL')
          .all()
          .map((row) => row.key)
      : [];
    const embeddedLogoKeys = [];
    if (tables.some((row) => row.name === 'staging_logo_objects')) {
      if (!tables.some((row) => row.name === 'staging_logo_chunks'))
        throw new Error('Faltan fragmentos de logos embebidos.');
      const embedded = db
        .prepare(
          'SELECT o.object_key,o.byte_size,o.chunk_count,COUNT(c.part) AS actual_chunks,' +
            'COALESCE(SUM(length(c.body)),0) AS actual_bytes,MIN(c.part) AS first_part,MAX(c.part) AS last_part,' +
            'SUM(CASE WHEN c.part<o.chunk_count-1 AND length(c.body)<>131072 THEN 1 ' +
            'WHEN c.part=o.chunk_count-1 AND length(c.body)<>o.byte_size-(o.chunk_count-1)*131072 THEN 1 ELSE 0 END) AS invalid_chunks ' +
            'FROM staging_logo_objects o LEFT JOIN staging_logo_chunks c ON c.object_key=o.object_key GROUP BY o.object_key',
        )
        .all();
      for (const object of embedded) {
        if (
          object.byte_size < 1 ||
          object.byte_size > 2097152 ||
          object.chunk_count !== Math.ceil(object.byte_size / 131072) ||
          object.actual_chunks !== object.chunk_count ||
          object.actual_bytes !== object.byte_size ||
          object.first_part !== 0 ||
          object.last_part !== object.chunk_count - 1 ||
          object.invalid_chunks !== 0
        )
          throw new Error('Integridad de logo embebido inválida.');
        embeddedLogoKeys.push(object.object_key);
      }
    }
    return {
      counts,
      logoKeys: [...new Set(logos)].sort(),
      embeddedLogoKeys: embeddedLogoKeys.sort(),
    };
  } finally {
    db.close();
  }
}
export async function createLocalBackup({
  database,
  objects,
  output,
  objectsMetadata,
  acknowledgeStopped = false,
}) {
  if (!acknowledgeStopped) throw new Error('Detén el Worker local y confirma acknowledgeStopped.');
  database = resolve(database);
  objects = objects ? resolve(objects) : undefined;
  output = resolve(output);
  destinationGuard(output);
  if (await exists(output)) throw new Error('El destino ya existe; no se sobrescribirá.');
  if (
    objects &&
    (output === objects ||
      (relative(objects, output).split(sep)[0] !== '..' && !isAbsolute(relative(objects, output))))
  )
    throw new Error('El destino no puede estar dentro de los objetos fuente.');
  const sourceFiles = objects ? await files(objects) : [];
  const metadata = objectsMetadata || {};
  if (sourceFiles.some((key) => !metadata[key] || typeof metadata[key] !== 'object'))
    throw new Error('Faltan metadatos de objetos R2.');
  const before = await Promise.all(
    sourceFiles.map(async (name) => ({
      key: name,
      file: 'objects/' + name,
      sha256: await sha(child(objects, name)),
      size: (await lstat(child(objects, name))).size,
      httpMetadata: metadata[name].httpMetadata || {},
      customMetadata: metadata[name].customMetadata || {},
    })),
  );
  await mkdir(output, { mode: 0o700 });
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    await sqliteBackup(db, join(output, 'database.sqlite'));
  } finally {
    db.close();
  }
  const integrity = inspectDatabase(join(output, 'database.sqlite'));
  for (const entry of before) {
    const destination = child(output, entry.file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(child(objects, entry.key), destination, constants.COPYFILE_EXCL);
    if (
      (await sha(destination)) !== entry.sha256 ||
      (await sha(child(objects, entry.key))) !== entry.sha256
    )
      throw new Error('Los objetos cambiaron durante el respaldo; la copia no está completa.');
  }
  if (objects && JSON.stringify(sourceFiles) !== JSON.stringify(await files(objects)))
    throw new Error('El inventario cambió durante el respaldo.');
  const objectKeys = new Set([
    ...before.map((object) => object.key),
    ...integrity.embeddedLogoKeys,
  ]);
  if (integrity.logoKeys.some((key) => !objectKeys.has(key)))
    throw new Error('Faltan objetos R2 referenciados por la base.');
  const manifest = {
    format,
    createdAt: new Date().toISOString(),
    database: {
      file: 'database.sqlite',
      sha256: await sha(join(output, 'database.sqlite')),
      counts: integrity.counts,
    },
    objects: before,
    logoKeys: integrity.logoKeys,
    embeddedLogoKeys: integrity.embeddedLogoKeys,
  };
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  return { tables: Object.keys(integrity.counts).length, objects: before.length };
}
export async function verifyLocalBackup(input) {
  input = resolve(input);
  const manifest = JSON.parse(await readFile(await checkedFile(input, 'manifest.json'), 'utf8'));
  await checkedFile(input, 'database.sqlite');
  if (
    manifest.format !== format ||
    manifest.database?.file !== 'database.sqlite' ||
    !Array.isArray(manifest.objects)
  )
    throw new Error('Formato de respaldo no admitido.');
  if ((await sha(join(input, 'database.sqlite'))) !== manifest.database.sha256)
    throw new Error('Hash de base inválido.');
  const integrity = inspectDatabase(join(input, 'database.sqlite'));
  if (JSON.stringify(integrity.counts) !== JSON.stringify(manifest.database.counts))
    throw new Error('Conteos de base inválidos.');
  const keys = new Set();
  for (const object of manifest.objects) {
    if (keys.has(object.key) || object.file !== 'objects/' + object.key)
      throw new Error('Inventario de objetos inválido.');
    keys.add(object.key);
    const path = await checkedFile(input, object.file);
    const stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size !== object.size ||
      (await sha(path)) !== object.sha256
    )
      throw new Error('Integridad de objeto inválida.');
  }
  if (
    JSON.stringify(integrity.embeddedLogoKeys) !== JSON.stringify(manifest.embeddedLogoKeys || [])
  )
    throw new Error('Inventario de logos embebidos inválido.');
  for (const key of integrity.embeddedLogoKeys) keys.add(key);
  if (integrity.logoKeys.some((key) => !keys.has(key)))
    throw new Error('Falta un logo referenciado.');
  return manifest;
}
export async function restoreLocalBackup({ input, target, confirmation }) {
  if (confirmation !== 'RESTAURAR EN ENTORNO AISLADO')
    throw new Error('Falta confirmación de restauración aislada.');
  target = resolve(target);
  destinationGuard(target);
  if (await exists(target)) throw new Error('El destino ya existe; nunca se sobrescribe una base.');
  const manifest = await verifyLocalBackup(input);
  await mkdir(target, { mode: 0o700 });
  await writeFile(
    join(target, 'ISOLATED-RECOVERY.txt'),
    'Copia aislada. No es una base productiva.\n',
    { flag: 'wx' },
  );
  await copyFile(
    join(resolve(input), 'database.sqlite'),
    join(target, 'database.sqlite'),
    constants.COPYFILE_EXCL,
  );
  for (const object of manifest.objects) {
    const destination = child(target, object.file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(child(resolve(input), object.file), destination, constants.COPYFILE_EXCL);
  }
  await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  await verifyLocalBackup(target);
  return {
    target,
    tables: Object.keys(manifest.database.counts).length,
    objects: manifest.objects.length,
  };
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--local' || args[i] === '--acknowledge-stopped')
      options[args[i].slice(2)] = true;
    else if (
      [
        '--database',
        '--objects',
        '--metadata',
        '--output',
        '--input',
        '--target',
        '--confirmation',
      ].includes(args[i])
    ) {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Falta un argumento.');
      options[args[i].slice(2)] = args[++i];
    } else
      throw new Error('Opción no permitida; esta herramienta solo trabaja con copias locales.');
  }
  if (!options.local) throw new Error('Se requiere --local. No se admiten destinos remotos.');
  let result;
  if (command === 'backup' && options.database && options.output)
    result = await createLocalBackup({
      database: options.database,
      objects: options.objects,
      objectsMetadata: options.metadata
        ? JSON.parse(await readFile(resolve(options.metadata), 'utf8'))
        : undefined,
      output: options.output,
      acknowledgeStopped: options['acknowledge-stopped'],
    });
  else if (command === 'verify' && options.input) {
    const manifest = await verifyLocalBackup(options.input);
    result = { valid: true, objects: manifest.objects.length };
  } else if (command === 'restore' && options.input && options.target)
    result = await restoreLocalBackup({
      input: options.input,
      target: options.target,
      confirmation: options.confirmation,
    });
  else throw new Error('Uso: recovery.mjs backup|verify|restore --local con rutas explícitas.');
  console.log(JSON.stringify(result));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
