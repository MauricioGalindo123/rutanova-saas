import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const allowedSourceModules = new Set([
  'src/demo-main.tsx',
  'src/DemoSite.tsx',
  'src/DemoShowcase.tsx',
  'src/demo-showcase.css',
  'src/demo-label.ts',
  'src/PublicForm.tsx',
  'src/PublicFormExtras.tsx',
  'src/PublicAgencyPicker.tsx',
  'src/PublicDeliveryPicker.tsx',
  'src/DeliveryInformation.tsx',
  'src/delivery-information.css',
  // Shared public UI only; demo data never enables the customer-memory feature.
  'src/CustomerMemoryControls.tsx',
  'src/public-agency-picker.css',
  'src/public-form.css',
  'shared/public-form.ts',
  'shared/delivery-coverage.ts',
  'shared/peru-ubigeo-data.json',
  'shared/peru-ubigeo.ts',
  'shared/shipment-input.ts',
  'src/FulfillmentCalendar.tsx',
  'src/TurnstileChallenge.tsx',
  'src/RutaNovaPromotion.tsx',
  'src/operations.css',
  'src/demo.css',
  'shared/demo.ts',
  'src/LegalPage.tsx',
  'src/components.tsx',
  'src/styles.css',
  'src/experience.css',
  'src/lib/api.ts',
  'src/lib/brand.ts',
  'src/lib/plans.ts',
  'src/lib/accessibility.ts',
  'shared/fulfillment.ts',
  // Public carrier identifiers only; provider clients and catalog data remain excluded.
  'shared/carriers.ts',
  'shared/calendar-date.ts',
  'shared/plan-pricing.ts',
  'src/BillingCyclePicker.tsx',
  'index.html',
  'docs/legal/PRIVACY.md',
  'docs/legal/TERMS.md',
  'docs/legal/DPA.md',
]);

export default defineConfig({
  root,
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'rutanova-isolated-demo-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (!html.includes('src="/src/main.tsx"')) throw new Error('DEMO_ENTRY_NOT_RECOGNIZED');
          return html.replace('src="/src/main.tsx"', 'src="/src/demo-main.tsx"');
        },
      },
      buildStart() {
        this.emitFile({
          type: 'asset',
          fileName: 'demo-logo.svg',
          source:
            '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" rx="12" fill="#111827"/><text x="80" y="62" text-anchor="middle" fill="#f97316" font-family="Arial,sans-serif" font-size="32" font-weight="bold">DEMO</text></svg>',
        });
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
              throw new Error('PRIVATE_MODULE_IN_DEMO_BUILD: ' + relative);
            if (!inProject && /^(?:[A-Za-z]:\/|\/)/.test(path) && !path.includes('/node_modules/'))
              throw new Error('EXTERNAL_MODULE_IN_PUBLIC_BUILD');
          }
        }
      },
    },
  ],
  build: { outDir: 'dist-demo', emptyOutDir: true, sourcemap: false },
  server: { host: '127.0.0.1', port: 5183, strictPort: true },
});
