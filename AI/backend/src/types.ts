export type Role = 'CUSTOMER' | 'TELLER' | 'ADMIN' | 'AUDITOR';

export type AccountType = 'CHECKING' | 'SAVINGS' | 'SYSTEM_TREASURY';
export type AccountStatus = 'ACTIVE' | 'FROZEN' | 'CLOSED';
export type TransactionType = 'TRANSFER' | 'DEPOSIT' | 'WITHDRAWAL' | 'ADJUSTMENT';
export type TransactionStatus = 'POSTED' | 'FAILED' | 'REVERSED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface AccountRow {
  id: string;
  account_number: string;
  user_id: string | null;
  account_type: AccountType;
  currency: string;
  balance_cents: string | number;
  daily_transfer_limit_cents: string | number;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface LedgerEntryRow {
  id: string;
  transaction_id: string;
  account_id: string;
  direction: 'DEBIT' | 'CREDIT';
  amount_cents: string | number;
  balance_after_cents: string | number;
  created_at: string;
}
