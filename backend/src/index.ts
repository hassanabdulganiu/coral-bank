import 'dotenv/config';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { createPool, isUsingInMemoryDb } from './db/pool.js';
import { seedDatabase } from './db/seed.js';

const PORT = Number(process.env.PORT || 4000);

async function main() {
  const pool = createPool();
  await runMigrations(pool);
  await seedDatabase(pool);

  const app = createApp(pool);
  app.listen(PORT, () => {
    console.log(
      `CoreBank API listening on http://localhost:${PORT} (DB: ${
        isUsingInMemoryDb() ? 'in-memory pg-mem' : 'PostgreSQL'
      })`
    );
  });
}

main().catch((err) => {
  console.error('Failed to start CoreBank API:', err);
  process.exit(1);
});
