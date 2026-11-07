import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { lstat } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { landingPreparationReport } from './landing-check.mjs';

// Local build only: no Wrangler deployment, remote resource creation or credentials.
const root = fileURLToPath(new URL('..', import.meta.url));
const output = resolve(root, 'dist-landing');
if (dirname(output) !== resolve(root) || basename(output) !== 'dist-landing')
  throw new Error('UNSAFE_LANDING_BUILD_DIRECTORY');
const previous = await lstat(output).catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (previous?.isSymbolicLink()) throw new Error('LANDING_BUILD_DIRECTORY_IS_SYMLINK');
await build({ configFile: fileURLToPath(new URL('../vite.landing.config.ts', import.meta.url)) });
const report = await landingPreparationReport();
console.log(JSON.stringify(report, null, 2));
if (!report.configuration.safe || !report.build.safe) process.exitCode = 1;
