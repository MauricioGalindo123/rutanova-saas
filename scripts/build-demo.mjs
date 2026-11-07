import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { lstat } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { demoPreparationReport } from './demo-check.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)),
  output = resolve(root, 'dist-demo');
if (dirname(output) !== resolve(root) || basename(output) !== 'dist-demo')
  throw Error('UNSAFE_DEMO_BUILD_PATH');
const previous = await lstat(output).catch((e) => {
  if (e.code === 'ENOENT') return null;
  throw e;
});
if (previous?.isSymbolicLink()) throw Error('DEMO_BUILD_SYMLINK');
await build({ configFile: fileURLToPath(new URL('../vite.demo.config.ts', import.meta.url)) });
const report = await demoPreparationReport();
console.log(JSON.stringify(report, null, 2));
if (!report.configurationSafe || !report.build.safe) process.exitCode = 1;
