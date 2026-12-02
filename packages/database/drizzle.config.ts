import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: {
    // Se provee vía variable de entorno; nunca hardcodear.
    url: process.env.DATABASE_URL ?? '',
  },
  strict: true,
  verbose: true,
});
