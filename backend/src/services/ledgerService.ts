import crypto from 'node:crypto';
import { DbPool, withTransaction } from '../db/pool.js';
import { SYSTEM_TREASURY_ACCOUNT_NUMBER } from '../db/seed.js';
import type { AccountRow, Role } from '../types.js';
import { recordAuditLog } from './auditService.js';

export class BankingError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'BankingError';
  }
}

export interface TransferParams {
  fromAccountId: string;
  toAccountNumber: string;
  amountCents: number;
  description: string;
  actorUserId: string;
  actorRole: Role;
  enforceOwnership: boolean;
  idempotencyKey?: string;
  ipAddress?: string;
}

export interface PostedTransactionResult {
  transactionId: string;
  referenceCode: string;
  type: 'TRANSFER' | 'DEPOSIT' | 'WITHDRAWAL';
  amountCents: number;
  fromBalanceAfterCents: number;
  toBalanceAfterCents: number;
}

function generateReferenceCode(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
}

export async function executeTransfer(
  pool: DbPool,
  params: TransferParams
): Promise<PostedTransactionResult> {
  if (!Number.isSafeInteger(params.amountCents) || params.amountCents <= 0) {
    throw new BankingError(400, 'Transfer amount must be a positive integer in cents');
  }

  return withTransaction(pool, async (client) => {
    if (params.idempotencyKey) {
      const existing = await client.query<{
        id: string;
        reference_code: string;
        amount_cents: string;
      }>(
        `SELECT id, reference_code, amount_cents FROM transactions WHERE idempotency_key = $1`,
        [params.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        return {
          transactionId: row.id,
          referenceCode: row.reference_code,
          type: 'TRANSFER',
          amountCents: Number(row.amount_cents),
          fromBalanceAfterCents: 0,
          toBalanceAfterCents: 0,
        };
      }
    }

    const fromLookup = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE id = $1`,
      [params.fromAccountId]
    );
    if (fromLookup.rows.length === 0) {
      throw new BankingError(404, 'Source account not found');
    }

    const toLookup = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE account_number = $1`,
      [params.toAccountNumber.trim()]
    );
    if (toLookup.rows.length === 0) {
      throw new BankingError(404, 'Destination account not found');
    }

    const fromId = fromLookup.rows[0].id;
    const toId = toLookup.rows[0].id;

    if (fromId === toId) {
      throw new BankingError(400, 'Cannot transfer to the same account');
    }

    // Lock both accounts in deterministic ID order to prevent deadlocks
    const orderedIds = [fromId, toId].sort();
    const locked = await client.query<AccountRow>(
      `SELECT * FROM accounts WHERE id = $1 OR id = $2 ORDER BY id ASC FOR UPDATE`,
      [orderedIds[0], orderedIds[1]]
    );

    const fromAccount = locked.rows.find((a) => a.id === fromId);
    const toAccount = locked.rows.find((a) => a.id === toId);

    if (!fromAccount || !toAccount) {
      throw new BankingError(404, 'Account not found');
    }

    if (params.enforceOwnership && fromAccount.user_id !== params.actorUserId) {
      throw new BankingError(403, 'You do not own the source account');
    }

    if (fromAccount.status !== 'ACTIVE') {
      throw new BankingError(
        403,
        `Source account is ${fromAccount.status.toLowerCase()} and cannot send funds`
      );
    }

    if (toAccount.status !== 'ACTIVE') {
      throw new BankingError(
        403,
        `Destination account is ${toAccount.status.toLowerCase()} and cannot receive funds`
      );
    }

    const currentFromBalance = Number(fromAccount.balance_cents);
    const currentToBalance = Number(toAccount.balance_cents);

    if (currentFromBalance < params.amountCents) {
      throw new BankingError(400, 'Insufficient funds');
    }

    const dailyLimit = Number(fromAccount.daily_transfer_limit_cents);
    const dailyUsageRes = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(le.amount_cents), 0)::text AS total
       FROM ledger_entries le
       JOIN transactions t ON t.id = le.transaction_id
       WHERE le.account_id = $1
         AND le.direction = 'DEBIT'
         AND t.type = 'TRANSFER'
         AND t.status = 'POSTED'
         AND t.created_at >= NOW() - INTERVAL '24 hours'`,
      [fromAccount.id]
    );
    const usedLast24h = Number(dailyUsageRes.rows[0]?.total ?? 0);
    if (usedLast24h + params.amountCents > dailyLimit) {
      throw new BankingError(
        400,
        `Daily transfer limit exceeded (limit: $${(dailyLimit / 100).toFixed(2)})`
      );
    }

    const newFromBalance = currentFromBalance - params.amountCents;
    const newToBalance = currentToBalance + params.amountCents;
    const txnId = crypto.randomUUID();
    const referenceCode = generateReferenceCode('TXN');

    await client.query(
      `INSERT INTO transactions (id, reference_code, idempotency_key, type, status, amount_cents, currency, description, initiated_by)
       VALUES ($1, $2, $3, 'TRANSFER', 'POSTED', $4, $5, $6, $7)`,
      [
        txnId,
        referenceCode,
        params.idempotencyKey ?? null,
        params.amountCents,
        fromAccount.currency,
        params.description.trim() || 'Account transfer',
        params.actorUserId,
      ]
    );

    await client.query(
      `INSERT INTO ledger_entries (id, transaction_id, account_id, direction, amount_cents, balance_after_cents)
       VALUES
         ($1, $2, $3, 'DEBIT', $4, $5),
         ($6, $2, $7, 'CREDIT', $4, $8)`,
      [
        crypto.randomUUID(),
        txnId,
        fromAccount.id,
        params.amountCents,
        newFromBalance,
        crypto.randomUUID(),
        toAccount.id,
        newToBalance,
      ]
    );

    await client.query(
      `UPDATE accounts SET balance_cents = $1, updated_at = NOW() WHERE id = $2`,
      [newFromBalance, fromAccount.id]
    );
    await client.query(
      `UPDATE accounts SET balance_cents = $1, updated_at = NOW() WHERE id = $2`,
      [newToBalance, toAccount.id]
    );

    await recordAuditLog(client, {
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'TRANSFER_POSTED',
      targetType: 'TRANSACTION',
      targetId: txnId,
      metadata: {
        referenceCode,
        fromAccountNumber: fromAccount.account_number,
        toAccountNumber: toAccount.account_number,
        amountCents: params.amountCents,
      },
      ipAddress: params.ipAddress,
    });

    return {
      transactionId: txnId,
      referenceCode,
      type: 'TRANSFER',
      amountCents: params.amountCents,
      fromBalanceAfterCents: newFromBalance,
      toBalanceAfterCents: newToBalance,
    };
  });
}

export interface TreasuryOperationParams {
  accountId: string;
  operation: 'DEPOSIT' | 'WITHDRAWAL';
  amountCents: number;
  description: string;
  actorUserId: string;
  actorRole: Role;
  ipAddress?: string;
}

export async function executeTreasuryOperation(
  pool: DbPool,
  params: TreasuryOperationParams
): Promise<PostedTransactionResult> {
  if (!Number.isSafeInteger(params.amountCents) || params.amountCents <= 0) {
    throw new BankingError(400, 'Amount must be a positive integer in cents');
  }

  return withTransaction(pool, async (client) => {
    const treasuryLookup = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE account_number = $1`,
      [SYSTEM_TREASURY_ACCOUNT_NUMBER]
    );
    if (treasuryLookup.rows.length === 0) {
      throw new BankingError(500, 'System treasury account is not configured');
    }

    const treasuryId = treasuryLookup.rows[0].id;
    if (treasuryId === params.accountId) {
      throw new BankingError(400, 'Cannot operate directly on system treasury');
    }

    const orderedIds = [treasuryId, params.accountId].sort();
    const locked = await client.query<AccountRow>(
      `SELECT * FROM accounts WHERE id = $1 OR id = $2 ORDER BY id ASC FOR UPDATE`,
      [orderedIds[0], orderedIds[1]]
    );

    const treasury = locked.rows.find((a) => a.id === treasuryId);
    const target = locked.rows.find((a) => a.id === params.accountId);

    if (!treasury || !target) {
      throw new BankingError(404, 'Target account not found');
    }

    if (target.status !== 'ACTIVE') {
      throw new BankingError(
        403,
        `Account is ${target.status.toLowerCase()} and cannot be modified`
      );
    }

    const treasuryBalance = Number(treasury.balance_cents);
    const targetBalance = Number(target.balance_cents);

    if (params.operation === 'WITHDRAWAL' && targetBalance < params.amountCents) {
      throw new BankingError(400, 'Insufficient funds for withdrawal');
    }

    const isDeposit = params.operation === 'DEPOSIT';
    const newTreasuryBalance = isDeposit
      ? treasuryBalance - params.amountCents
      : treasuryBalance + params.amountCents;
    const newTargetBalance = isDeposit
      ? targetBalance + params.amountCents
      : targetBalance - params.amountCents;

    const txnId = crypto.randomUUID();
    const referenceCode = generateReferenceCode(isDeposit ? 'DEP' : 'WDR');

    await client.query(
      `INSERT INTO transactions (id, reference_code, type, status, amount_cents, currency, description, initiated_by)
       VALUES ($1, $2, $3, 'POSTED', $4, $5, $6, $7)`,
      [
        txnId,
        referenceCode,
        params.operation,
        params.amountCents,
        target.currency,
        params.description.trim() || `${params.operation} by staff`,
        params.actorUserId,
      ]
    );

    await client.query(
      `INSERT INTO ledger_entries (id, transaction_id, account_id, direction, amount_cents, balance_after_cents)
       VALUES
         ($1, $2, $3, $4, $5, $6),
         ($7, $2, $8, $9, $5, $10)`,
      [
        crypto.randomUUID(),
        txnId,
        treasury.id,
        isDeposit ? 'DEBIT' : 'CREDIT',
        params.amountCents,
        newTreasuryBalance,
        crypto.randomUUID(),
        target.id,
        isDeposit ? 'CREDIT' : 'DEBIT',
        newTargetBalance,
      ]
    );

    await client.query(
      `UPDATE accounts SET balance_cents = $1, updated_at = NOW() WHERE id = $2`,
      [newTreasuryBalance, treasury.id]
    );
    await client.query(
      `UPDATE accounts SET balance_cents = $1, updated_at = NOW() WHERE id = $2`,
      [newTargetBalance, target.id]
    );

    await recordAuditLog(client, {
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: isDeposit ? 'DEPOSIT_POSTED' : 'WITHDRAWAL_POSTED',
      targetType: 'ACCOUNT',
      targetId: target.id,
      metadata: {
        referenceCode,
        accountNumber: target.account_number,
        amountCents: params.amountCents,
        balanceAfterCents: newTargetBalance,
      },
      ipAddress: params.ipAddress,
    });

    return {
      transactionId: txnId,
      referenceCode,
      type: params.operation,
      amountCents: params.amountCents,
      fromBalanceAfterCents: isDeposit ? newTreasuryBalance : newTargetBalance,
      toBalanceAfterCents: isDeposit ? newTargetBalance : newTreasuryBalance,
    };
  });
}
