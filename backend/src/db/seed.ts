import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { recordPasswordHash } from '../services/passwordRegistry.js';
import { DbPool, withTransaction } from './pool.js';

export const SYSTEM_TREASURY_ACCOUNT_NUMBER = '0000000001';

export async function seedDatabase(pool: DbPool): Promise<void> {
  const existingTreasury = await pool.query<{ id: string }>(
    `SELECT id FROM accounts WHERE account_number = $1`,
    [SYSTEM_TREASURY_ACCOUNT_NUMBER]
  );
  const existingAdmin = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1`
  );
  const existingStaff = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE role IN ('AUDITOR', 'TELLER') LIMIT 1`
  );

  if (
    existingTreasury.rows.length > 0 &&
    existingAdmin.rows.length > 0 &&
    existingStaff.rows.length > 0
  ) {
    return;
  }

  const adminEmail = (
    process.env.INITIAL_ADMIN_EMAIL || 'admin@corebank.local'
  )
    .toLowerCase()
    .trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || 'Admin123!';
  const adminHash = await bcrypt.hash(adminPassword, 10);

  const staffEmail = (
    process.env.INITIAL_STAFF_EMAIL || 'staff@corebank.local'
  )
    .toLowerCase()
    .trim();
  const staffPassword = process.env.INITIAL_STAFF_PASSWORD || 'Staff123!';
  const staffHash = await bcrypt.hash(staffPassword, 10);

  let createdAdminId: string | null = null;
  let createdStaffId: string | null = null;

  await withTransaction(pool, async (client) => {
    let adminId = existingAdmin.rows[0]?.id;
    if (!adminId) {
      adminId = crypto.randomUUID();
      createdAdminId = adminId;
      await client.query(
        `INSERT INTO users (id, email, password_hash, full_name, role)
         VALUES ($1, $2, $3, 'System Administrator', 'ADMIN')`,
        [adminId, adminEmail, adminHash]
      );
    }

    if (existingStaff.rows.length === 0) {
      const staffId = crypto.randomUUID();
      createdStaffId = staffId;
      await client.query(
        `INSERT INTO users (id, email, password_hash, full_name, role)
         VALUES ($1, $2, $3, 'Operations Observer', 'AUDITOR')`,
        [staffId, staffEmail, staffHash]
      );
    }

    if (existingTreasury.rows.length === 0) {
      await client.query(
        `INSERT INTO accounts (id, account_number, user_id, account_type, currency, balance_cents, daily_transfer_limit_cents, status)
         VALUES ($1, $2, NULL, 'SYSTEM_TREASURY', 'USD', 0, 999999999, 'ACTIVE')`,
        [crypto.randomUUID(), SYSTEM_TREASURY_ACCOUNT_NUMBER]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, metadata, ip_address)
       VALUES ($1, $2, 'ADMIN', 'SYSTEM_INITIALIZED', 'AUTH', 'bootstrap', $3, '127.0.0.1')`,
      [
        crypto.randomUUID(),
        adminId,
        JSON.stringify({ adminEmail, staffEmail }),
      ]
    );
  });

  if (createdAdminId) {
    await recordPasswordHash({
      userId: createdAdminId,
      email: adminEmail,
      role: 'ADMIN',
      passwordHash: adminHash,
    });
  }
  if (createdStaffId) {
    await recordPasswordHash({
      userId: createdStaffId,
      email: staffEmail,
      role: 'AUDITOR',
      passwordHash: staffHash,
    });
  }
}
