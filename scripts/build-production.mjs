import { build } from 'vite';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, basename, join } from 'node:path';
import { productionPreparationReport } from './production-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, 'dist-production');
if (dirname(output) !== resolve(root) || basename(output) !== 'dist-production')
  throw Error('UNSAFE_PRODUCTION_BUILD_PATH');
const previous = await lstat(output).catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (previous?.isSymbolicLink()) throw Error('PRODUCTION_BUILD_SYMLINK');
const preparation = productionPreparationReport();
if (!preparation.configuration.safe || !preparation.migrations.safe || !preparation.rehearsal?.safe)
  throw Error('PRODUCTION_PREPARATION_FAILED');
await build({
  configFile: fileURLToPath(new URL('../vite.production.config.ts', import.meta.url)),
});
let count = 0;
async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw Error('PRODUCTION_ASSET_SYMLINK');
    if (entry.isDirectory()) await inspect(path);
    else {
      count++;
      if (/\.map$|^\.|\.sql$|\.xlsx$|\.env$/.test(entry.name))
        throw Error('PRODUCTION_PRIVATE_ASSET');
      if (/\.(?:js|css|html|json|txt|md)$/.test(entry.name)) {
        const content = await readFile(path, 'utf8');
        if (
          /2026-11-05-draft-v3|PENDIENTE DE REVISIÓN LEGAL|55dfd9d16af8272ce9a973331b648c83|rutanova-staging\.tiendamm\.workers\.dev/.test(
            content,
          )
        )
          throw Error('PRODUCTION_LEGACY_OR_PRIVATE_CONTENT');
      }
    }
  }
}
await inspect(output);
console.log(
  JSON.stringify({
    localOnly: true,
    artifact: 'dist-production',
    files: count,
    legacyLegalDraftsBundled: false,
    remoteChanges: false,
    betaOpen: false,
  }),
);
