export type Role = 'CUSTOMER' | 'TELLER' | 'ADMIN' | 'AUDITOR';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  totpEnabled?: boolean;
  avatarUrl?: string | null;
}

export interface Account {
  id: string;
  account_number: string;
  account_type: string;
  currency: string;
  balance_cents: number;
  daily_transfer_limit_cents: number;
  status: 'ACTIVE' | 'FROZEN' | 'CLOSED';
  created_at: string;
  customer_id?: string;
  customer_email?: string;
  customer_name?: string;
}

export interface CustomerTransaction {
  entry_id: string;
  direction: 'DEBIT' | 'CREDIT';
  amount_cents: number;
  balance_after_cents: number;
  transaction_id: string;
  reference_code: string;
  type: string;
  status: string;
  description: string;
  destination_bank?: string | null;
  destination_account?: string | null;
  is_demo?: boolean;
  created_at: string;
}

export interface AdminTransaction {
  id: string;
  reference_code: string;
  type: string;
  status: string;
  amount_cents: number;
  currency: string;
  description: string;
  destination_bank?: string | null;
  destination_account?: string | null;
  is_demo?: boolean;
  created_at: string;
  debit_account_number: string | null;
  credit_account_number: string | null;
  initiated_by_email: string | null;
}

export const EXTERNAL_BANKS = [
  'PayPal',
  'BDO UniBank',
  'Cash App',
  'Bank of America',
  'Chase Bank',
  'Wells Fargo',
  'Citibank',
  'HSBC',
  'BPI (Bank of the Philippine Islands)',
  'Metrobank',
  'Wise',
] as const;

export const SUPPORTED_BANKS = [
  'CoreBank',
  ...EXTERNAL_BANKS,
] as const;

export interface AuditLog {
  id: string;
  actor_user_id: string | null;
  actor_role: string;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  ip_address: string;
  created_at: string;
}

export interface SupportMessage {
  id: string;
  user_id: string | null;
  sender_name: string;
  sender_email: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  admin_reply: string | null;
  replied_by_email?: string | null;
  replied_at: string | null;
  created_at: string;
}

const TOKEN_KEY = 'corebank_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function formatMoney(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const escape = (val: string | number | null | undefined) => {
    const s = val === null || val === undefined ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
