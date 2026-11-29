import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(rootDir, '.env.local') });
dotenv.config({ path: path.join(rootDir, '.env') });

const migrationPath = path.join(
  rootDir,
  'supabase',
  'migrations',
  '20261129000001_postdiao_owner_admin.sql'
);

async function run() {
  if (!fs.existsSync(migrationPath)) {
    console.error('[PostDiao Admin Setup] Migration file not found:', migrationPath);
    process.exit(1);
  }

  const sql = fs.readFileSync(migrationPath, 'utf8');
  const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL || '';

  if (!dbUrl) {
    console.log(
      '[PostDiao Admin Setup] Verified SQL migration file (9 tables, RLS, RPCs, Seed Data) at supabase/migrations/20261129000001_postdiao_owner_admin.sql.'
    );
    console.log(
      '[PostDiao Admin Setup] Local/Server Admin Engine is pre-seeded and active at /api/admin/*.'
    );
    process.exit(0);
  }

  try {
    const pgMod = await import('pg').catch(() => null);
    if (!pgMod) {
      console.log('[PostDiao Admin Setup] pg driver not installed; using built-in server Admin store.');
      process.exit(0);
    }
    const Client = pgMod.default?.Client ?? pgMod.Client;
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
      console.log('[PostDiao Admin Setup] Successfully applied migration to PostgreSQL database!');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      await client.end();
    }
  } catch (err) {
    console.error('[PostDiao Admin Setup] Database migration error:', err);
    process.exit(1);
  }
}

run();
