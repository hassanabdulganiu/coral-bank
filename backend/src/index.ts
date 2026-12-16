import 'dotenv/config';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { createPool, isUsingInMemoryDb } from './db/pool.js';
import { seedDatabase } from './db/seed.js';
import { seedMarketplace } from './db/seedMarketplace.js';

const PORT = Number(process.env.PORT || 4000);

let appPromise: Promise<Express> | undefined;

function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = (async () => {
      const pool = createPool();
      await runMigrations(pool);
      await seedDatabase(pool);
      await seedMarketplace(pool);
      return createApp(pool);
    })();
    appPromise.catch(() => {
      appPromise = undefined;
    });
  }
  return appPromise;
}

// Used by Vercel: every request is passed to the Express app.
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp();
  app(req, res);
}

// Used locally (npm run dev): start a normal server.
if (!process.env.VERCEL) {
  getApp()
    .then((app) => {
      app.listen(PORT, () => {
        console.log(
          `CoreBank API listening on http://localhost:${PORT} (DB: ${
            isUsingInMemoryDb() ? 'in-memory pg-mem' : 'PostgreSQL'
          })`
        );
      });
    })
    .catch((err) => {
      console.error('Failed to start CoreBank API:', err);
      process.exit(1);
    });
}