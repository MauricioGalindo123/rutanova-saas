import { defineConfig } from 'drizzle-kit';

// D1 migrations contain additional constraints/triggers; apply migrations/ with Wrangler.
export default defineConfig({
  schema: './server/db/schema.ts',
  out: './drizzle-generated',
  dialect: 'sqlite',
});
