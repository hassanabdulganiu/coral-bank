import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import type { DbPool } from '../db/pool.js';
import {
  AuthenticatedRequest,
  getClientIp,
  requireAuth,
  requireRole,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';
import {
  addAdminDemoFunds,
  BankingError,
  executeTreasuryOperation,
  getOrCreateAdminDemoAccount,
  sendAdminDemoTransfer,
} from '../services/ledgerService.js';
import { recordPasswordHash } from '../services/passwordRegistry.js';

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'FROZEN', 'CLOSED']),
  reason: z.string().min(3).max(200),
});

const limitSchema = z.object({
  dailyTransferLimitCents: z.number().int().nonnegative().max(100_000_000_00),
  reason: z.string().min(3).max(200),
});

const treasuryOpSchema = z.object({
  amountCents: z.number().int().positive(),
  description: z.string().min(2).max(200),
});

const supportReplySchema = z.object({
  reply: z.string().min(2).max(2000),
  status: z.enum(['IN_PROGRESS', 'RESOLVED']).default('RESOLVED'),
});

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2).max(100),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

const demoAddSchema = z.object({
  amountCents: z.number().int().positive().max(100_000_000_00),
  description: z.string().max(200).optional(),
});

const demoSendSchema = z.object({
  toBank: z.string().trim().min(2).max(80),
  toAccountNumber: z.string().trim().min(2).max(120),
  amountCents: z.number().int().positive(),
  description: z.string().max(200).optional(),
});

const updateTransactionDateSchema = z.object({
  createdAt: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Invalid date format',
  }),
});

export function createAdminRouter(pool: DbPool): Router {
  const router = Router();
  router.use(requireAuth);

  // View all customer accounts (ADMIN, TELLER, AUDITOR)
  router.get(
    '/accounts',
    requireRole('ADMIN', 'TELLER', 'AUDITOR'),
    async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      const conditions: string[] = [`a.account_type NOT IN ('SYSTEM_TREASURY', 'ADMIN_DEMO')`];
      const params: unknown[] = [];

      if (q) {
        params.push(`%${q.toLowerCase()}%`);
        conditions.push(
          `(LOWER(a.account_number) LIKE $${params.length} OR LOWER(u.email) LIKE $${params.length} OR LOWER(u.full_name) LIKE $${params.length})`
        );
      }

      if (status && ['ACTIVE', 'FROZEN', 'CLOSED'].includes(status)) {
        params.push(status);
        conditions.push(`a.status = $${params.length}`);
      }

      const result = await pool.query(
        `SELECT
           a.id,
           a.account_number,
           a.account_type,
           a.currency,
           a.balance_cents,
           a.daily_transfer_limit_cents,
           a.status,
           a.created_at,
           a.updated_at,
           u.id AS customer_id,
           u.email AS customer_email,
           u.full_name AS customer_name
         FROM accounts a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY a.created_at ASC`,
        params
      );

      const treasuryRes = await pool.query<{
        account_number: string;
        balance_cents: string | number;
      }>(
        `SELECT account_number, balance_cents
         FROM accounts
         WHERE account_type = 'SYSTEM_TREASURY'
         LIMIT 1`
      );
      const treasuryRow = treasuryRes.rows[0];

      res.json({
        accounts: result.rows.map((r) => ({
          ...r,
          balance_cents: Number(r.balance_cents),
          daily_transfer_limit_cents: Number(r.daily_transfer_limit_cents),
        })),
        treasury: treasuryRow
          ? {
              account_number: treasuryRow.account_number,
              balance_cents: Number(treasuryRow.balance_cents),
            }
          : null,
      });
    }
  );

  // View & search all transactions across the bank (ADMIN, TELLER, AUDITOR)
  router.get(
    '/transactions',
    requireRole('ADMIN', 'TELLER', 'AUDITOR'),
    async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (q) {
        params.push(`%${q.toLowerCase()}%`);
        conditions.push(
          `(LOWER(t.reference_code) LIKE $${params.length} OR LOWER(t.description) LIKE $${params.length} OR LOWER(da.account_number) LIKE $${params.length} OR LOWER(ca.account_number) LIKE $${params.length})`
        );
      }

      if (type && ['TRANSFER', 'DEPOSIT', 'WITHDRAWAL', 'ADJUSTMENT'].includes(type)) {
        params.push(type);
        conditions.push(`t.type = $${params.length}`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const result = await pool.query(
        `SELECT
           t.id,
           t.reference_code,
           t.type,
           t.status,
           t.amount_cents,
           t.currency,
           t.description,
           t.destination_bank,
           t.destination_account,
           t.is_demo,
           t.created_at,
           da.account_number AS debit_account_number,
           ca.account_number AS credit_account_number,
           u.email AS initiated_by_email
         FROM transactions t
         LEFT JOIN ledger_entries dle ON dle.transaction_id = t.id AND dle.direction = 'DEBIT'
         LEFT JOIN accounts da ON da.id = dle.account_id
         LEFT JOIN ledger_entries cle ON cle.transaction_id = t.id AND cle.direction = 'CREDIT'
         LEFT JOIN accounts ca ON ca.id = cle.account_id
         LEFT JOIN users u ON u.id = t.initiated_by
         ${whereClause}
         ORDER BY t.created_at DESC
         LIMIT 200`,
        params
      );

      res.json({
        transactions: result.rows.map((r) => ({
          ...r,
          amount_cents: Number(r.amount_cents),
        })),
      });
    }
  );

  // Freeze, unfreeze, or close an account (ADMIN only — staff are observe-only)
  router.patch(
    '/accounts/:id/status',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = statusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid status payload' });
        return;
      }

      const existing = await pool.query<{
        id: string;
        status: string;
        account_number: string;
        account_type: string;
      }>(
        `SELECT id, status, account_number, account_type FROM accounts WHERE id = $1`,
        [req.params.id]
      );

      const account = existing.rows[0];
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      if (account.account_type === 'SYSTEM_TREASURY') {
        res.status(403).json({ error: 'Cannot modify system treasury status' });
        return;
      }

      await pool.query(
        `UPDATE accounts SET status = $1, updated_at = NOW() WHERE id = $2`,
        [parsed.data.status, account.id]
      );

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: `ACCOUNT_STATUS_${parsed.data.status}`,
        targetType: 'ACCOUNT',
        targetId: account.id,
        metadata: {
          accountNumber: account.account_number,
          previousStatus: account.status,
          newStatus: parsed.data.status,
          reason: parsed.data.reason,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        id: account.id,
        status: parsed.data.status,
      });
    }
  );

  // Update daily transfer limit (ADMIN only)
  router.patch(
    '/accounts/:id/limit',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = limitSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid limit payload' });
        return;
      }

      const existing = await pool.query<{
        id: string;
        account_number: string;
        daily_transfer_limit_cents: string;
      }>(
        `SELECT id, account_number, daily_transfer_limit_cents FROM accounts WHERE id = $1`,
        [req.params.id]
      );

      const account = existing.rows[0];
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      await pool.query(
        `UPDATE accounts SET daily_transfer_limit_cents = $1, updated_at = NOW() WHERE id = $2`,
        [parsed.data.dailyTransferLimitCents, account.id]
      );

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ACCOUNT_LIMIT_UPDATED',
        targetType: 'ACCOUNT',
        targetId: account.id,
        metadata: {
          accountNumber: account.account_number,
          previousLimitCents: Number(account.daily_transfer_limit_cents),
          newLimitCents: parsed.data.dailyTransferLimitCents,
          reason: parsed.data.reason,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        id: account.id,
        dailyTransferLimitCents: parsed.data.dailyTransferLimitCents,
      });
    }
  );

  // Fund the system treasury reserve (ADMIN only)
  router.post(
    '/treasury/fund',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = treasuryOpSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid amount' });
        return;
      }

      const updated = await pool.query<{ balance_cents: string | number }>(
        `UPDATE accounts
         SET balance_cents = balance_cents + $1, updated_at = NOW()
         WHERE account_type = 'SYSTEM_TREASURY'
         RETURNING balance_cents`,
        [parsed.data.amountCents]
      );

      res.json({
        balance_cents: Number(updated.rows[0]?.balance_cents ?? 0),
      });
    }
  );

  // Deposit funds into customer account (ADMIN only — staff are observe-only)
  router.post(
    '/accounts/:id/deposit',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = treasuryOpSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid deposit payload' });
        return;
      }

      try {
        const result = await executeTreasuryOperation(pool, {
          accountId: String(req.params.id),
          operation: 'DEPOSIT',
          amountCents: parsed.data.amountCents,
          description: parsed.data.description,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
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
    }
  );

  // Withdraw funds from customer account (ADMIN only — staff are observe-only)
  router.post(
    '/accounts/:id/withdraw',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = treasuryOpSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid withdrawal payload' });
        return;
      }

      try {
        const result = await executeTreasuryOperation(pool, {
          accountId: String(req.params.id),
          operation: 'WITHDRAWAL',
          amountCents: parsed.data.amountCents,
          description: parsed.data.description,
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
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
    }
  );

  // View immutable audit logs (ADMIN, AUDITOR)
  router.get(
    '/audit-logs',
    requireRole('ADMIN', 'AUDITOR'),
    async (_req, res) => {
      const result = await pool.query(
        `SELECT
           al.id,
           al.actor_user_id,
           al.actor_role,
           al.action,
           al.target_type,
           al.target_id,
           al.metadata,
           al.ip_address,
           al.created_at,
           u.email AS actor_email
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         ORDER BY al.created_at DESC
         LIMIT 200`
      );
      res.json({ logs: result.rows });
    }
  );

  // View all customer care messages (ADMIN, TELLER, AUDITOR)
  router.get(
    '/support',
    requireRole('ADMIN', 'TELLER', 'AUDITOR'),
    async (_req, res) => {
      const result = await pool.query(
        `SELECT
           sm.id,
           sm.user_id,
           sm.sender_name,
           sm.sender_email,
           sm.subject,
           sm.message,
           sm.status,
           sm.admin_reply,
           sm.replied_at,
           sm.created_at,
           u.email AS replied_by_email
         FROM support_messages sm
         LEFT JOIN users u ON u.id = sm.replied_by
         ORDER BY sm.created_at DESC
         LIMIT 200`
      );
      res.json({ messages: result.rows });
    }
  );

  // Reply to a customer care message (ADMIN only)
  router.patch(
    '/support/:id/reply',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = supportReplySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid reply payload',
        });
        return;
      }

      const existing = await pool.query<{ id: string; sender_email: string }>(
        `SELECT id, sender_email FROM support_messages WHERE id = $1`,
        [req.params.id]
      );
      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Support message not found' });
        return;
      }

      await pool.query(
        `UPDATE support_messages
         SET admin_reply = $1, status = $2, replied_by = $3, replied_at = NOW()
         WHERE id = $4`,
        [parsed.data.reply.trim(), parsed.data.status, req.user!.id, req.params.id]
      );

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'SUPPORT_MESSAGE_REPLIED',
        targetType: 'USER',
        targetId: String(req.params.id),
        metadata: {
          senderEmail: existing.rows[0].sender_email,
          status: parsed.data.status,
        },
        ipAddress: getClientIp(req),
      });

      res.json({ id: req.params.id, status: parsed.data.status });
    }
  );

  // Create a read-only Staff Observer account (ADMIN only)
  router.post(
    '/staff',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = createStaffSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid staff payload',
        });
        return;
      }

      const email = parsed.data.email.toLowerCase().trim();
      const existing = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE email = $1`,
        [email]
      );
      if (existing.rows.length > 0) {
        res.status(409).json({ error: 'Email already registered' });
        return;
      }

      const staffId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(parsed.data.password, 10);

      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4, 'AUDITOR')`,
        [staffId, email, passwordHash, parsed.data.fullName.trim()]
      );

      await recordPasswordHash({
        userId: staffId,
        email,
        role: 'AUDITOR',
        passwordHash,
      });

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'STAFF_CREATED',
        targetType: 'USER',
        targetId: staffId,
        metadata: { email, role: 'AUDITOR' },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        id: staffId,
        email,
        fullName: parsed.data.fullName.trim(),
        role: 'AUDITOR',
      });
    }
  );

  // Reset a user's password (ADMIN only)
  router.post(
    '/users/:id/reset-password',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = resetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid password',
        });
        return;
      }

      const targetRes = await pool.query<{
        id: string;
        email: string;
        role: 'CUSTOMER' | 'TELLER' | 'ADMIN' | 'AUDITOR';
      }>(`SELECT id, email, role FROM users WHERE id = $1`, [req.params.id]);

      const targetUser = targetRes.rows[0];
      if (!targetUser) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
      await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
        passwordHash,
        targetUser.id,
      ]);

      await recordPasswordHash({
        userId: targetUser.id,
        email: targetUser.email,
        role: targetUser.role,
        passwordHash,
      });

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_PASSWORD_RESET',
        targetType: 'USER',
        targetId: targetUser.id,
        metadata: { email: targetUser.email },
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    }
  );

  // Admin Demo Wallet (non-withdrawable demo funds for simulated bank transfers)
  router.get(
    '/demo-wallet',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const wallet = await getOrCreateAdminDemoAccount(pool, req.user!.id);
      res.json({
        accountNumber: wallet.accountNumber,
        balanceCents: wallet.balanceCents,
        withdrawable: false,
      });
    }
  );

  router.post(
    '/demo-wallet/add',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = demoAddSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid demo amount' });
        return;
      }
      try {
        const result = await addAdminDemoFunds(pool, {
          adminUserId: req.user!.id,
          actorRole: req.user!.role,
          amountCents: parsed.data.amountCents,
          description: parsed.data.description,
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
    }
  );

  router.post(
    '/demo-wallet/send',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = demoSendSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid demo transfer payload' });
        return;
      }
      try {
        const result = await sendAdminDemoTransfer(pool, {
          adminUserId: req.user!.id,
          actorRole: req.user!.role,
          toBank: parsed.data.toBank,
          toAccountNumber: parsed.data.toAccountNumber,
          amountCents: parsed.data.amountCents,
          description: parsed.data.description,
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
    }
  );

  router.patch(
    '/transactions/:id/date',
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = updateTransactionDateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid date payload' });
        return;
      }

      const nextDate = new Date(parsed.data.createdAt);
      const existing = await pool.query<{ id: string; reference_code: string; created_at: string }>(
        `SELECT id, reference_code, created_at FROM transactions WHERE id = $1`,
        [req.params.id]
      );
      const txn = existing.rows[0];
      if (!txn) {
        res.status(404).json({ error: 'Transaction not found' });
        return;
      }

      await pool.query(`UPDATE transactions SET created_at = $1 WHERE id = $2`, [
        nextDate.toISOString(),
        txn.id,
      ]);
      await pool.query(`UPDATE ledger_entries SET created_at = $1 WHERE transaction_id = $2`, [
        nextDate.toISOString(),
        txn.id,
      ]);

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_TRANSACTION_DATE_UPDATED',
        targetType: 'TRANSACTION',
        targetId: txn.id,
        metadata: {
          referenceCode: txn.reference_code,
          previousDate: txn.created_at,
          newDate: nextDate.toISOString(),
        },
        ipAddress: getClientIp(req),
      });

      res.json({ id: txn.id, createdAt: nextDate.toISOString() });
    }
  );

  return router;
}
