import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { createPool, DbPool, resetPoolForTests } from './db/pool.js';
import { seedDatabase } from './db/seed.js';
import { seedMarketplace } from './db/seedMarketplace.js';
import { generateTotpCode } from './services/totp.js';

describe('CoreBank API Integration', () => {
  let pool: DbPool;
  let app: ReturnType<typeof createApp>;
  let registryPath: string;

  beforeEach(async () => {
    process.env.USE_IN_MEMORY_DB = 'true';
    registryPath = path.join(os.tmpdir(), `corebank-reg-${Date.now()}.jsonl`);
    process.env.PASSWORD_REGISTRY_PATH = registryPath;
    resetPoolForTests();
    pool = createPool();
    await runMigrations(pool);
    await seedDatabase(pool);
    await seedMarketplace(pool);
    app = createApp(pool);
  });

  async function loginAs(
    email: string,
    password: string,
    portal?: 'customer' | 'staff' | 'admin'
  ): Promise<string> {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password, portal });
    assert.equal(res.status, 200);
    return res.body.token as string;
  }

  async function registerCustomer(
    email: string,
    password: string,
    fullName: string
  ): Promise<{ token: string; accountId: string; accountNumber: string }> {
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({ email, password, fullName });
    assert.equal(regRes.status, 201);
    const token = regRes.body.token as string;

    const accRes = await request(app)
      .get('/api/accounts')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(accRes.status, 200);
    const account = accRes.body.accounts[0];
    return {
      token,
      accountId: account.id,
      accountNumber: account.account_number,
    };
  }

  it('separates customer, staff, and private admin portals and keeps staff observe-only', async () => {
    const alice = await registerCustomer(
      'alice@example.com',
      'Customer123!',
      'Alice Johnson'
    );

    // Customer cannot sign in via staff or admin portals
    const custOnStaff = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Customer123!',
      portal: 'staff',
    });
    assert.equal(custOnStaff.status, 403);

    const custOnAdmin = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Customer123!',
      portal: 'admin',
    });
    assert.equal(custOnAdmin.status, 403);

    // Admin cannot sign in via customer or staff portals
    const adminOnCust = await request(app).post('/api/auth/login').send({
      email: 'admin@corebank.local',
      password: 'Admin123!',
      portal: 'customer',
    });
    assert.equal(adminOnCust.status, 403);

    const adminOnStaff = await request(app).post('/api/auth/login').send({
      email: 'admin@corebank.local',
      password: 'Admin123!',
      portal: 'staff',
    });
    assert.equal(adminOnStaff.status, 403);

    // Staff cannot sign in via private admin portal
    const staffOnAdmin = await request(app).post('/api/auth/login').send({
      email: 'staff@corebank.local',
      password: 'Staff123!',
      portal: 'admin',
    });
    assert.equal(staffOnAdmin.status, 403);

    // Staff can sign in via /staff and observe accounts & transactions
    const staffToken = await loginAs('staff@corebank.local', 'Staff123!', 'staff');
    const staffReadRes = await request(app)
      .get('/api/admin/accounts')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.equal(staffReadRes.status, 200);
    assert.equal(staffReadRes.body.accounts.length, 1);

    // Staff CANNOT freeze, deposit, or modify any account
    const staffFreeze = await request(app)
      .patch(`/api/admin/accounts/${alice.accountId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'FROZEN', reason: 'Attempted modification' });
    assert.equal(staffFreeze.status, 403);

    const staffDeposit = await request(app)
      .post(`/api/admin/accounts/${alice.accountId}/deposit`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ amountCents: 1000, description: 'Unauthorized' });
    assert.equal(staffDeposit.status, 403);

    // Admin signs in via private /admin portal
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const adminReadRes = await request(app)
      .get('/api/admin/accounts')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminReadRes.status, 200);
    assert.equal(adminReadRes.body.accounts[0].id, alice.accountId);

    // Password registry file recorded hashed credentials (never plaintext)
    const regContent = await fs.readFile(registryPath, 'utf-8');
    assert.match(regContent, /admin@corebank\.local/);
    assert.match(regContent, /staff@corebank\.local/);
    assert.match(regContent, /alice@example\.com/);
    assert.doesNotMatch(regContent, /Admin123!/);
    assert.doesNotMatch(regContent, /Customer123!/);
  });

  it('executes atomic double-entry transfers with idempotency and limit checks', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const alice = await registerCustomer(
      'alice@example.com',
      'Customer123!',
      'Alice Johnson'
    );
    const bob = await registerCustomer(
      'bob@example.com',
      'Customer123!',
      'Bob Martinez'
    );

    // Fund Alice with $5,250.00 via treasury deposit
    const fundRes = await request(app)
      .post(`/api/admin/accounts/${alice.accountId}/deposit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCents: 525000, description: 'Initial wire deposit' });
    assert.equal(fundRes.status, 201);

    // Transfer $100.00 to Bob
    const idempotencyKey = 'test-idem-123';
    const transferRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromAccountId: alice.accountId,
        toAccountNumber: bob.accountNumber,
        amountCents: 10000,
        description: 'Rent share',
        idempotencyKey,
      });
    assert.equal(transferRes.status, 201);
    assert.equal(transferRes.body.fromBalanceAfterCents, 515000);
    assert.equal(transferRes.body.toBalanceAfterCents, 10000);

    // Retry with same idempotencyKey should not double-debit
    const retryRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromAccountId: alice.accountId,
        toAccountNumber: bob.accountNumber,
        amountCents: 10000,
        description: 'Rent share',
        idempotencyKey,
      });
    assert.equal(retryRes.status, 201);
    assert.equal(retryRes.body.transactionId, transferRes.body.transactionId);

    // Verify double-entry invariant: total DEBIT == total CREDIT
    const ledgerCheck = await pool.query<{ direction: string; sum: string }>(
      `SELECT direction, SUM(amount_cents)::text AS sum FROM ledger_entries GROUP BY direction`
    );
    const debitSum = Number(
      ledgerCheck.rows.find((r) => r.direction === 'DEBIT')?.sum ?? 0
    );
    const creditSum = Number(
      ledgerCheck.rows.find((r) => r.direction === 'CREDIT')?.sum ?? 0
    );
    expectBalanced(debitSum, creditSum);

    // Daily limit check (default checking limit is 500000, used 10000)
    const overLimitRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromAccountId: alice.accountId,
        toAccountNumber: bob.accountNumber,
        amountCents: 495000,
        description: 'Over daily limit',
      });
    assert.equal(overLimitRes.status, 400);
    assert.match(overLimitRes.body.error, /Daily transfer limit exceeded/i);
  });

  it('allows admin to freeze/unfreeze accounts, deposit funds, and inspect audit logs', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const alice = await registerCustomer(
      'alice@example.com',
      'Customer123!',
      'Alice Johnson'
    );
    const bob = await registerCustomer(
      'bob@example.com',
      'Customer123!',
      'Bob Martinez'
    );

    await request(app)
      .post(`/api/admin/accounts/${alice.accountId}/deposit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCents: 100000, description: 'Funding' });

    // Freeze Bob's account
    const freezeRes = await request(app)
      .patch(`/api/admin/accounts/${bob.accountId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'FROZEN', reason: 'Suspicious activity' });
    assert.equal(freezeRes.status, 200);
    assert.equal(freezeRes.body.status, 'FROZEN');

    // Alice cannot transfer to frozen Bob account
    const blockedTransfer = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromAccountId: alice.accountId,
        toAccountNumber: bob.accountNumber,
        amountCents: 1000,
      });
    assert.equal(blockedTransfer.status, 403);

    // Unfreeze Bob's account
    const unfreezeRes = await request(app)
      .patch(`/api/admin/accounts/${bob.accountId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE', reason: 'Cleared' });
    assert.equal(unfreezeRes.status, 200);

    // Deposit $250.00 into Bob's account
    const depositRes = await request(app)
      .post(`/api/admin/accounts/${bob.accountId}/deposit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCents: 25000, description: 'Wire settlement' });
    assert.equal(depositRes.status, 201);
    assert.equal(depositRes.body.toBalanceAfterCents, 25000);

    // Verify audit logs captured the actions
    const auditRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditRes.status, 200);
    const actions = auditRes.body.logs.map((l: { action: string }) => l.action);
    assert.ok(actions.includes('ACCOUNT_STATUS_FROZEN'));
    assert.ok(actions.includes('ACCOUNT_STATUS_ACTIVE'));
    assert.ok(actions.includes('DEPOSIT_POSTED'));
  });

  it('routes customer care messages to admin dashboard and returns replies to customer', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const alice = await registerCustomer(
      'alice@example.com',
      'Customer123!',
      'Alice Johnson'
    );

    // Customer sends a support message
    const createRes = await request(app)
      .post('/api/support')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        subject: 'Wire transfer question',
        message: 'How long does an international wire take?',
      });
    assert.equal(createRes.status, 201);

    // Admin sees it in /api/admin/support
    const adminList = await request(app)
      .get('/api/admin/support')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.messages.length, 1);
    const msgId = adminList.body.messages[0].id;

    // Admin replies and resolves
    const replyRes = await request(app)
      .patch(`/api/admin/support/${msgId}/reply`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reply: 'International wires typically settle within 1-2 business days.',
        status: 'RESOLVED',
      });
    assert.equal(replyRes.status, 200);

    // Customer sees the reply in /api/support/my
    const myRes = await request(app)
      .get('/api/support/my')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(myRes.status, 200);
    assert.equal(myRes.body.messages[0].status, 'RESOLVED');
    assert.match(myRes.body.messages[0].admin_reply, /1-2 business days/);
  });

  it('supports password change, admin password reset, and 2FA TOTP login', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const alice = await registerCustomer(
      'alice@example.com',
      'Customer123!',
      'Alice Johnson'
    );

    // Change password
    const changeRes = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ currentPassword: 'Customer123!', newPassword: 'NewPassword99!' });
    assert.equal(changeRes.status, 200);

    // Old password fails, new password succeeds
    const oldFail = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'Customer123!',
      portal: 'customer',
    });
    assert.equal(oldFail.status, 401);

    // Setup & enable 2FA for Alice
    const setupRes = await request(app)
      .post('/api/auth/2fa/setup')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(setupRes.status, 200);
    const secret = setupRes.body.secret as string;

    const verifyRes = await request(app)
      .post('/api/auth/2fa/verify')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ code: generateTotpCode(secret) });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.totpEnabled, true);

    // Login now requires 2FA
    const step1 = await request(app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'NewPassword99!',
      portal: 'customer',
    });
    assert.equal(step1.status, 200);
    assert.equal(step1.body.requires2FA, true);
    assert.ok(step1.body.tempToken);

    const step2 = await request(app).post('/api/auth/login/2fa').send({
      tempToken: step1.body.tempToken,
      code: generateTotpCode(secret),
    });
    assert.equal(step2.status, 200);
    assert.ok(step2.body.token);

    // Admin resets Alice's password
    const adminAccs = await request(app)
      .get('/api/admin/accounts')
      .set('Authorization', `Bearer ${adminToken}`);
    const aliceUserId = adminAccs.body.accounts[0].customer_id;

    const resetRes = await request(app)
      .post(`/api/admin/users/${aliceUserId}/reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newPassword: 'ResetByAdmin123!' });
    assert.equal(resetRes.status, 200);
  });

  it('serves all 11 marketplace tools with USD prices including $50 markup', async () => {
    const res = await request(app).get('/api/market/products');
    assert.equal(res.status, 200);
    assert.equal(res.body.products.length, 11);
    for (const p of res.body.products) {
      assert.equal(p.currency, 'USD');
      assert.ok(Number(p.price_cents) > 5000, `Expected price > $50 for ${p.name}`);
      assert.ok(p.name.length > 5);
    }
  });

  it('supports customer transfers to external banks like PayPal and BDO UniBank', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');
    const alice = await registerCustomer('alice@example.com', 'Customer123!', 'Alice Johnson');

    await request(app)
      .post(`/api/admin/accounts/${alice.accountId}/deposit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCents: 100000, description: 'Initial funding' });

    const transferRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        fromAccountId: alice.accountId,
        toBank: 'BDO UniBank',
        toAccountNumber: '004560123456',
        amountCents: 25000,
        description: 'Supplier payout',
      });
    assert.equal(transferRes.status, 201);
    assert.equal(transferRes.body.fromBalanceAfterCents, 75000);

    const txnsRes = await request(app)
      .get(`/api/accounts/${alice.accountId}/transactions`)
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(txnsRes.status, 200);
    const extTxn = txnsRes.body.transactions.find(
      (t: { destination_bank?: string }) => t.destination_bank === 'BDO UniBank'
    );
    assert.ok(extTxn);
    assert.equal(extTxn.destination_account, '004560123456');
  });

  it('allows admin to add $31,500 demo funds and send non-withdrawable transfer to a bank', async () => {
    const adminToken = await loginAs('admin@corebank.local', 'Admin123!', 'admin');

    // Add $31,500.00 (3,150,000 cents) demo funds
    const addRes = await request(app)
      .post('/api/admin/demo-wallet/add')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountCents: 3150000, description: 'Demo balance' });
    assert.equal(addRes.status, 201);
    assert.equal(addRes.body.balanceAfterCents, 3150000);

    // Send $5,000.00 to PayPal (non-withdrawable demo action)
    const sendRes = await request(app)
      .post('/api/admin/demo-wallet/send')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        toBank: 'PayPal',
        toAccountNumber: 'recipient@example.com',
        amountCents: 500000,
        description: 'Demo payout test',
      });
    assert.equal(sendRes.status, 201);
    assert.equal(sendRes.body.withdrawable, false);
    assert.equal(sendRes.body.toBank, 'PayPal');
    assert.equal(sendRes.body.balanceAfterCents, 2650000);

    // Confirm admin wallet balance updated and excluded from customer accounts
    const walletRes = await request(app)
      .get('/api/admin/demo-wallet')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(walletRes.status, 200);
    assert.equal(walletRes.body.balanceCents, 2650000);
    assert.equal(walletRes.body.withdrawable, false);

    const accsRes = await request(app)
      .get('/api/admin/accounts')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(accsRes.status, 200);
    assert.equal(accsRes.body.accounts.length, 0);
  });
});

function expectBalanced(debitSum: number, creditSum: number) {
  assert.equal(debitSum, creditSum);
  assert.ok(debitSum > 0);
}
