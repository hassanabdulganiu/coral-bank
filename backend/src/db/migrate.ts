import fs from 'node:fs';
import path from 'node:path';
import type { DbPool } from './pool.js';

export async function runMigrations(pool: DbPool): Promise<void> {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf-8');
  await pool.query(sql);
}
