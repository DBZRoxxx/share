import { neon } from '@neondatabase/serverless'
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http'
import * as schema from './schema'

export type Db = NeonHttpDatabase<typeof schema>

let db: Db | null = null

/** The accounts database (Neon Postgres, set up from the Vercel dashboard), or null if not configured. */
export function getDb(): Db | null {
  if (db) return db
  const url = process.env.DATABASE_URL
  if (!url) return null
  db = drizzle(neon(url), { schema })
  return db
}

export { schema }
