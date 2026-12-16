import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import type { DbPool } from './db/pool.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createCustomerRouter } from './routes/customer.js';
import { createMarketplaceRouter } from './routes/marketplace.js';
import { createSupportRouter } from './routes/support.js';

export function createApp(pool: DbPool) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'corebank-api' });
  });

  app.use('/api/auth', createAuthRouter(pool));
  app.use('/api/market', createMarketplaceRouter(pool));
  app.use('/api', createSupportRouter(pool));
  app.use('/api', createCustomerRouter(pool));
  app.use('/api/admin', createAdminRouter(pool));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
