import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { DbPool, withTransaction } from '../db/pool.js';
import {
  AuthenticatedRequest,
  getClientIp,
  requireAuth,
  signTemp2FAToken,
  signToken,
  verifyTemp2FAToken,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { recordAuditLog } from '../services/auditService.js';
import { sendVerificationEmail } from '../services/emailService.js';
import { recordPasswordHash } from '../services/passwordRegistry.js';
import { generateTotpSecret, verifyTotpCode } from '../services/totp.js';
import type { Role } from '../types.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  portal: z.enum(['customer', 'staff', 'admin']).optional(),
});

const verify2FALoginSchema = z.object({
  tempToken: z.string().min(1),
  code: z.string().length(6),
});

const sendCodeSchema = z.object({
  email: z.string().email(),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[^A-Za-z0-9]/, 'Password must include a special character'),
  fullName: z.string().min(2).max(100),
  verificationCode: z.string().length(6).optional(),
  verificationToken: z.string().min(1).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 25,
  message: 'Too many login attempts. Please try again later.',
});

const registerLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 20,
  message: 'Too many account registrations from this IP.',
});

export function createAuthRouter(pool: DbPool): Router {
  const router = Router();

  router.post('/login', loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email or password format' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const ip = getClientIp(req);

    const result = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      role: Role;
      totp_secret: string | null;
      totp_enabled: boolean;
      avatar_url: string | null;
    }>(
      `SELECT id, email, password_hash, full_name, role, totp_secret, totp_enabled, avatar_url
       FROM users WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) {
      await recordAuditLog(pool, {
        actorUserId: user?.id ?? null,
        actorRole: user?.role ?? 'ANONYMOUS',
        action: 'LOGIN_FAILED',
        targetType: 'AUTH',
        targetId: email,
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    if (parsed.data.portal === 'customer' && user.role !== 'CUSTOMER') {
      res.status(403).json({
        error: 'Staff and Admin accounts must sign in through their dedicated portals',
      });
      return;
    }

    if (
      parsed.data.portal === 'staff' &&
      user.role !== 'AUDITOR' &&
      user.role !== 'TELLER'
    ) {
      await recordAuditLog(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'STAFF_PORTAL_ACCESS_DENIED',
        targetType: 'AUTH',
        targetId: user.id,
        ipAddress: ip,
      });
      res.status(403).json({
        error:
          user.role === 'ADMIN'
            ? 'Admins must sign in through the private Admin Portal (/admin)'
            : 'Access denied. Staff credentials required.',
      });
      return;
    }

    if (parsed.data.portal === 'admin' && user.role !== 'ADMIN') {
      await recordAuditLog(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'ADMIN_PORTAL_ACCESS_DENIED',
        targetType: 'AUTH',
        targetId: user.id,
        ipAddress: ip,
      });
      res.status(403).json({
        error: 'Access denied. Administrator credentials required.',
      });
      return;
    }

    if (user.totp_enabled && user.totp_secret) {
      res.json({
        requires2FA: true,
        tempToken: signTemp2FAToken(user.id),
      });
      return;
    }

    const authUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
    };

    await recordAuditLog(pool, {
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      targetType: 'AUTH',
      targetId: user.id,
      ipAddress: ip,
    });

    res.json({
      token: signToken(authUser),
      user: {
        ...authUser,
        totpEnabled: Boolean(user.totp_enabled),
        avatarUrl: user.avatar_url ?? null,
      },
    });
  });

  router.post('/login/2fa', loginLimiter, async (req, res) => {
    const parsed = verify2FALoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid 2FA verification payload' });
      return;
    }

    const userId = verifyTemp2FAToken(parsed.data.tempToken);
    if (!userId) {
      res.status(401).json({ error: '2FA session expired. Please sign in again.' });
      return;
    }

    const result = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      role: Role;
      totp_secret: string | null;
      totp_enabled: boolean;
      avatar_url: string | null;
    }>(
      `SELECT id, email, full_name, role, totp_secret, totp_enabled, avatar_url FROM users WHERE id = $1`,
      [userId]
    );
    const user = result.rows[0];
    if (!user || !user.totp_enabled || !user.totp_secret) {
      res.status(401).json({ error: '2FA is not configured for this account' });
      return;
    }

    const ip = getClientIp(req);
    if (!verifyTotpCode(user.totp_secret, parsed.data.code)) {
      await recordAuditLog(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'LOGIN_2FA_FAILED',
        targetType: 'AUTH',
        targetId: user.id,
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Invalid 6-digit authentication code' });
      return;
    }

    const authUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
    };

    await recordAuditLog(pool, {
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      targetType: 'AUTH',
      targetId: user.id,
      metadata: { twoFactor: true },
      ipAddress: ip,
    });

    res.json({
      token: signToken(authUser),
      user: {
        ...authUser,
        totpEnabled: true,
        avatarUrl: user.avatar_url ?? null,
      },
    });
  });

  router.post('/register/send-code', registerLimiter, async (req, res) => {
    const parsed = sendCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email address' });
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

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const secret = process.env.JWT_SECRET || 'corebank-dev-secret-change-in-production';
    const verificationToken = jwt.sign(
      { email, codeHash, stage: 'email-verify' },
      secret,
      { expiresIn: '10m' }
    );

    try {
      await sendVerificationEmail(email, code);
      res.json({ verificationToken });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send verification email';
      console.error('Email send error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  router.post('/register', registerLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();

    if (process.env.RESEND_API_KEY || parsed.data.verificationToken) {
      if (!parsed.data.verificationCode || !parsed.data.verificationToken) {
        res.status(400).json({ error: 'Email verification code is required' });
        return;
      }
      try {
        const secret = process.env.JWT_SECRET || 'corebank-dev-secret-change-in-production';
        const payload = jwt.verify(parsed.data.verificationToken, secret) as {
          email?: string;
          codeHash?: string;
          stage?: string;
        };
        const expectedHash = crypto
          .createHash('sha256')
          .update(parsed.data.verificationCode)
          .digest('hex');
        if (
          payload.stage !== 'email-verify' ||
          payload.email !== email ||
          payload.codeHash !== expectedHash
        ) {
          res.status(400).json({ error: 'Invalid verification code' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Verification code expired or invalid' });
        return;
      }
    }
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1`,
      [email]
    );
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }

    const userId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const accountNumber = `10${Math.floor(10000000 + Math.random() * 89999999)}`;
    const ip = getClientIp(req);

    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO users (id, email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4, 'CUSTOMER')`,
        [userId, email, passwordHash, parsed.data.fullName.trim()]
      );

      await client.query(
        `INSERT INTO accounts (id, account_number, user_id, account_type, currency, balance_cents, daily_transfer_limit_cents, status)
         VALUES ($1, $2, $3, 'CHECKING', 'USD', 0, 500000, 'ACTIVE')`,
        [accountId, accountNumber, userId]
      );

      await recordAuditLog(client, {
        actorUserId: userId,
        actorRole: 'CUSTOMER',
        action: 'CUSTOMER_REGISTERED',
        targetType: 'USER',
        targetId: userId,
        metadata: { accountNumber },
        ipAddress: ip,
      });
    });

    await recordPasswordHash({
      userId,
      email,
      role: 'CUSTOMER',
      passwordHash,
    });

    const authUser = {
      id: userId,
      email,
      fullName: parsed.data.fullName.trim(),
      role: 'CUSTOMER' as const,
    };

    res.status(201).json({
      token: signToken(authUser),
      user: { ...authUser, totpEnabled: false },
    });
  });

  router.post(
    '/change-password',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid password input',
        });
        return;
      }

      const userRes = await pool.query<{
        id: string;
        email: string;
        role: Role;
        password_hash: string;
      }>(`SELECT id, email, role, password_hash FROM users WHERE id = $1`, [
        req.user!.id,
      ]);

      const user = userRes.rows[0];
      if (
        !user ||
        !(await bcrypt.compare(parsed.data.currentPassword, user.password_hash))
      ) {
        res.status(401).json({ error: 'Current password is incorrect' });
        return;
      }

      const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
      await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
        newHash,
        user.id,
      ]);

      await recordPasswordHash({
        userId: user.id,
        email: user.email,
        role: user.role,
        passwordHash: newHash,
      });

      await recordAuditLog(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'PASSWORD_CHANGED',
        targetType: 'USER',
        targetId: user.id,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    }
  );

  router.post(
    '/2fa/setup',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const secret = generateTotpSecret();
      await pool.query(
        `UPDATE users SET totp_secret = $1, totp_enabled = FALSE WHERE id = $2`,
        [secret, req.user!.id]
      );
      const otpauthUrl = `otpauth://totp/CoreBank:${encodeURIComponent(
        req.user!.email
      )}?secret=${secret}&issuer=CoreBank`;
      res.json({ secret, otpauthUrl });
    }
  );

  router.post(
    '/2fa/verify',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const userRes = await pool.query<{ totp_secret: string | null }>(
        `SELECT totp_secret FROM users WHERE id = $1`,
        [req.user!.id]
      );
      const secret = userRes.rows[0]?.totp_secret;
      if (!secret) {
        res.status(400).json({ error: 'Run 2FA setup first' });
        return;
      }

      if (!verifyTotpCode(secret, code)) {
        res.status(400).json({ error: 'Invalid 6-digit verification code' });
        return;
      }

      await pool.query(`UPDATE users SET totp_enabled = TRUE WHERE id = $1`, [
        req.user!.id,
      ]);

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'TWO_FACTOR_ENABLED',
        targetType: 'AUTH',
        targetId: req.user!.id,
        ipAddress: getClientIp(req),
      });

      res.json({ totpEnabled: true });
    }
  );

  router.post(
    '/2fa/disable',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';
      const userRes = await pool.query<{ password_hash: string }>(
        `SELECT password_hash FROM users WHERE id = $1`,
        [req.user!.id]
      );
      const hash = userRes.rows[0]?.password_hash;
      if (!hash || !(await bcrypt.compare(password, hash))) {
        res.status(401).json({ error: 'Incorrect password' });
        return;
      }

      await pool.query(
        `UPDATE users SET totp_enabled = FALSE, totp_secret = NULL WHERE id = $1`,
        [req.user!.id]
      );

      await recordAuditLog(pool, {
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'TWO_FACTOR_DISABLED',
        targetType: 'AUTH',
        targetId: req.user!.id,
        ipAddress: getClientIp(req),
      });

      res.json({ totpEnabled: false });
    }
  );

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await pool.query<{ totp_enabled: boolean; avatar_url: string | null }>(
      `SELECT totp_enabled, avatar_url FROM users WHERE id = $1`,
      [req.user!.id]
    );
    res.json({
      user: {
        ...req.user,
        totpEnabled: Boolean(result.rows[0]?.totp_enabled),
        avatarUrl: result.rows[0]?.avatar_url ?? null,
      },
    });
  });

  router.post('/avatar', requireAuth, async (req: AuthenticatedRequest, res) => {
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : null;
    if (avatarUrl && avatarUrl.length > 500_000) {
      res.status(400).json({ error: 'Profile picture is too large (max 350KB)' });
      return;
    }
    const updated = await pool.query<{ avatar_url: string | null }>(
      `UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING avatar_url`,
      [avatarUrl || null, req.user!.id]
    );
    res.json({ avatarUrl: updated.rows[0]?.avatar_url ?? null });
  });

  return router;
}
