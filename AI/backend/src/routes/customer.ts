import { Router } from 'express';
import { z } from 'zod';
import type { DbPool } from '../db/pool.js';
import {
  AuthenticatedRequest,
  getClientIp,
  requireAuth,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { BankingError, executeTransfer } from '../services/ledgerService.js';

const transferLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Transfer rate limit exceeded. Please wait a minute.',
});

const transferSchema = z.object({
  fromAccountId: z.string().uuid(),
  toBank: z.string().trim().min(2).max(80).optional().default('CoreBank'),
  toAccountNumber: z.string().trim().min(2).max(120),
  amountCents: z.number().int().positive(),
  description: z.string().max(200).optional().default('Account transfer'),
  idempotencyKey: z.string().max(100).optional(),
});

export function createCustomerRouter(pool: DbPool): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/accounts', async (req: AuthenticatedRequest, res) => {
    const result = await pool.query(
      `SELECT id, account_number, account_type, currency, balance_cents, daily_transfer_limit_cents, status, created_at
       FROM accounts
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [req.user!.id]
    );
    res.json({
      accounts: result.rows.map((r) => ({
        ...r,
        balance_cents: Number(r.balance_cents),
        daily_transfer_limit_cents: Number(r.daily_transfer_limit_cents),
      })),
    });
  });

  router.get('/accounts/:id/transactions', async (req: AuthenticatedRequest, res) => {
    const accountRes = await pool.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM accounts WHERE id = $1`,
      [req.params.id]
    );
    const account = accountRes.rows[0];
    if (!account) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    if (account.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to this account' });
      return;
    }

    const entries = await pool.query(
      `SELECT
         le.id AS entry_id,
         le.direction,
         le.amount_cents,
         le.balance_after_cents,
         t.id AS transaction_id,
         t.reference_code,
         t.type,
         t.status,
         t.description,
         t.destination_bank,
         t.destination_account,
         t.is_demo,
         t.created_at
       FROM ledger_entries le
       JOIN transactions t ON t.id = le.transaction_id
       WHERE le.account_id = $1
       ORDER BY t.created_at DESC
       LIMIT 100`,
      [account.id]
    );

    res.json({
      transactions: entries.rows.map((r) => ({
        ...r,
        amount_cents: Number(r.amount_cents),
        balance_after_cents: Number(r.balance_after_cents),
      })),
    });
  });

  router.post('/transfers', transferLimiter, async (req: AuthenticatedRequest, res) => {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid transfer payload' });
      return;
    }

    try {
      const result = await executeTransfer(pool, {
        fromAccountId: parsed.data.fromAccountId,
        toBank: parsed.data.toBank,
        toAccountNumber: parsed.data.toAccountNumber,
        amountCents: parsed.data.amountCents,
        description: parsed.data.description,
        idempotencyKey: parsed.data.idempotencyKey,
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        enforceOwnership: true,
        ipAddress: getClientIp(req),
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof BankingError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  return router;
}
