import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectLandingBuild } from '../scripts/landing-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
test('inspector público rechaza código privado, sourcemaps y cambios del mapa', async () => {
  await mkdir(join(root, '.test-state'), { recursive: true });
  const folder = await mkdtemp(join(root, '.test-state', 'landing-build-fixture-'));
  await mkdir(join(folder, 'assets'));
  await writeFile(
    join(folder, 'index.html'),
    '<html><script type="module" src="/assets/public-demo.js"></script></html>',
  );
  await writeFile(join(folder, 'assets/public-demo.js'), 'console.log("PUBLIC_SYNTHETIC_ONLY");');
  await copyFile(
    join(root, 'public/rutanova-mapa-integrado.webp'),
    join(folder, 'rutanova-mapa-integrado.webp'),
  );
  assert.equal((await inspectLandingBuild(folder)).safe, true);
  await writeFile(join(folder, 'assets/public-demo.js'), 'fetch("/api/me");');
  assert.equal((await inspectLandingBuild(folder)).safe, false);
  await writeFile(join(folder, 'assets/public-demo.js'), 'console.log("PUBLIC_SYNTHETIC_ONLY");');
  await writeFile(join(folder, 'assets/public-demo.js.map'), '{}');
  assert.equal((await inspectLandingBuild(folder)).safe, false);
  await writeFile(join(folder, 'rutanova-mapa-integrado.webp'), 'synthetic-changed-map');
  const changed = await inspectLandingBuild(folder);
  assert.equal(changed.mapUnchanged, false);
  assert.equal(changed.safe, false);
});

test('build público rechaza rastros del destino anterior en HTML, CSS y JavaScript', async () => {
  await mkdir(join(root, '.test-state'), { recursive: true });
  const folder = await mkdtemp(join(root, '.test-state', 'landing-account-fixture-'));
  await mkdir(join(folder, 'assets'));
  const html = '<html><script type="module" src="/assets/public-demo.js"></script></html>';
  await writeFile(join(folder, 'index.html'), html);
  await writeFile(join(folder, 'assets/public-demo.js'), 'console.log("PUBLIC_SYNTHETIC_ONLY");');
  await copyFile(
    join(root, 'public/rutanova-mapa-integrado.webp'),
    join(folder, 'rutanova-mapa-integrado.webp'),
  );
  for (const [file, value] of [
    ['index.html', html + '<a href="https://rutanova-public.tiendamm.workers.dev/">Viejo</a>'],
    ['assets/public-demo.css', '/* tiendamm.workers.dev */'],
    ['assets/public-demo.js', 'const oldAccount="55dfd9d16af8272ce9a973331b648c83";'],
  ]) {
    await writeFile(join(folder, file), value);
    assert.equal((await inspectLandingBuild(folder)).safe, false, file);
    await writeFile(join(folder, file), file === 'index.html' ? html : '');
    assert.equal((await inspectLandingBuild(folder)).safe, true, 'Recupera build seguro: ' + file);
  }
});
