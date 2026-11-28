import { defineConfig } from 'drizzle-kit'

// `npm run db:generate -w @share/web` writes SQL migrations to ./drizzle;
// `npm run db:migrate -w @share/web` applies them to DATABASE_URL
// (pull it with `vercel env pull apps/web/.env.local`).
export default defineConfig({
  dialect: 'postgresql',
  schema: './db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
})
