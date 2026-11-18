import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';

// Production legal pages are populated only from approved operator configuration.
// Keep legacy draft documents out of this artifact, while preserving other builds.
export default mergeConfig(
  base,
  defineConfig({
    define: { 'import.meta.env.VITE_PRODUCTION_APP': JSON.stringify('true') },
    plugins: [
      {
        name: 'exclude-legacy-legal-drafts',
        enforce: 'pre',
        resolveId(source) {
          if (/(?:^|\/)docs\/legal\/(?:PRIVACY|TERMS|DPA)\.md\?raw$/.test(source))
            return '\0production-empty-legal-document';
        },
        load(id) {
          if (id === '\0production-empty-legal-document') return 'export default "";';
        },
      },
    ],
    build: { outDir: 'dist-production', emptyOutDir: true, sourcemap: false },
  }),
);
