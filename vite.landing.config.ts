import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COMMERCIAL_LANDING_ORIGIN } from './shared/production-domains';

const root = fileURLToPath(new URL('.', import.meta.url));
const allowedSourceModules = new Set([
  'src/public-main.tsx',
  'src/PublicSite.tsx',
  'src/Landing.tsx',
  'src/BootSplash.tsx',
  'src/lib/smooth-scroll.ts',
  'src/BillingCyclePicker.tsx',
  'src/components.tsx',
  'src/styles.css',
  'src/experience.css',
  'src/lib/api.ts',
  'src/lib/brand.ts',
  'src/lib/plans.ts',
  'src/lib/accessibility.ts',
  'shared/calendar-date.ts',
  'shared/plan-pricing.ts',
  'shared/production-domains.ts',
  'index.html',
]);

export default defineConfig({
  root,
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'rutanova-isolated-public-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (!html.includes('src="/src/main.tsx"'))
            throw new Error('LANDING_ENTRY_NOT_RECOGNIZED');
          return html
            .replace('src="/src/main.tsx"', 'src="/src/public-main.tsx"')
            .replace(
              '</head>',
              `<link rel="canonical" href="${COMMERCIAL_LANDING_ORIGIN}/" /><meta property="og:url" content="${COMMERCIAL_LANDING_ORIGIN}/" /></head>`,
            );
        },
      },
      buildStart() {
        for (const name of ['favicon.svg', 'rutanova-mapa-integrado.webp'])
          this.emitFile({
            type: 'asset',
            fileName: name,
            source: readFileSync(new URL('public/' + name, import.meta.url)),
          });
      },
      generateBundle(_options, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type !== 'chunk') continue;
          for (const fullId of Object.keys(item.modules)) {
            const path = fullId.split('?')[0].replaceAll('\\', '/');
            const inProject = path
              .toLowerCase()
              .startsWith(root.replaceAll('\\', '/').toLowerCase());
            const relative = inProject ? path.slice(root.length) : '';
            if (
              inProject &&
              !relative.startsWith('node_modules/') &&
              !allowedSourceModules.has(relative)
            )
              throw new Error('PRIVATE_MODULE_IN_PUBLIC_BUILD: ' + relative);
            if (!inProject && /^(?:[A-Za-z]:\/|\/)/.test(path) && !path.includes('/node_modules/'))
              throw new Error('EXTERNAL_MODULE_IN_PUBLIC_BUILD');
          }
        }
      },
    },
  ],
  build: { outDir: 'dist-landing', emptyOutDir: true, sourcemap: false },
  server: { host: '127.0.0.1', port: 5182, strictPort: true },
});
