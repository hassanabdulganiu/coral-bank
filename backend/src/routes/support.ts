import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbPool } from '../db/pool.js';
import {
  AuthenticatedRequest,
  getClientIp,
  optionalAuth,
  requireAuth,
} from '../middleware/auth.js';
import { recordAuditLog } from '../services/auditService.js';

const createSupportSchema = z.object({
  senderName: z.string().min(2).max(100).optional(),
  senderEmail: z.string().email().optional(),
  subject: z.string().min(2).max(150),
  message: z.string().min(3).max(2000),
});

export function createSupportRouter(pool: DbPool): Router {
  const router = Router();

  router.post(
    '/support',
    optionalAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = createSupportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid support message',
        });
        return;
      }

      const senderName =
        req.user?.fullName || parsed.data.senderName?.trim() || '';
      const senderEmail = (
        req.user?.email ||
        parsed.data.senderEmail ||
        ''
      )
        .toLowerCase()
        .trim();

      if (!senderName || !senderEmail) {
        res.status(400).json({
          error: 'Name and email are required for guest support requests',
        });
        return;
      }

      const id = crypto.randomUUID();
      await pool.query(
        `INSERT INTO support_messages (id, user_id, sender_name, sender_email, subject, message, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'OPEN')`,
        [
          id,
          req.user?.id ?? null,
          senderName,
          senderEmail,
          parsed.data.subject.trim(),
          parsed.data.message.trim(),
        ]
      );

      await recordAuditLog(pool, {
        actorUserId: req.user?.id ?? null,
        actorRole: req.user?.role ?? 'ANONYMOUS',
        action: 'SUPPORT_MESSAGE_CREATED',
        targetType: 'USER',
        targetId: id,
        metadata: { senderEmail, subject: parsed.data.subject.trim() },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ id, status: 'OPEN' });
    }
  );

  router.get(
    '/support/my',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const result = await pool.query(
        `SELECT id, user_id, sender_name, sender_email, subject, message, status, admin_reply, replied_at, created_at
         FROM support_messages
         WHERE user_id = $1 OR LOWER(sender_email) = $2
         ORDER BY created_at DESC
         LIMIT 50`,
        [req.user!.id, req.user!.email.toLowerCase()]
      );
      res.json({ messages: result.rows });
    }
  );

  return router;
}
