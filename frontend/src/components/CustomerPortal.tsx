import { FormEvent, useEffect, useState } from 'react';
import { ArrowRightLeft, Download, RefreshCw, Wallet } from 'lucide-react';
import { Account, apiFetch, AuthUser, CustomerTransaction, downloadCsv, formatMoney, SUPPORTED_BANKS } from '../api';
import { CustomerCareWidget } from './CustomerCareWidget';

interface CustomerPortalProps {
  user?: AuthUser;
}

export function CustomerPortal({ user }: CustomerPortalProps) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [transactions, setTransactions] = useState<CustomerTransaction[]>([]);
  const [toBank, setToBank] = useState<string>('CoreBank');
  const [toAccountNumber, setToAccountNumber] = useState('');
  const [amountDollars, setAmountDollars] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function loadAccounts() {
    const data = await apiFetch<{ accounts: Account[] }>('/accounts');
    setAccounts(data.accounts);
    if (data.accounts.length > 0 && !selectedAccountId) {
      setSelectedAccountId(data.accounts[0].id);
    }
  }

  async function loadTransactions(accountId: string) {
    if (!accountId) return;
    const data = await apiFetch<{ transactions: CustomerTransaction[] }>(
      `/accounts/${accountId}/transactions`
    );
    setTransactions(data.transactions);
  }

  useEffect(() => {
    loadAccounts().catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (selectedAccountId) {
      loadTransactions(selectedAccountId).catch((e) => setError(e.message));
    }
  }, [selectedAccountId]);

  async function handleTransfer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = Math.round(Number(amountDollars) * 100);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid positive amount');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ referenceCode: string; amountCents: number }>(
        '/transfers',
        {
          method: 'POST',
          body: JSON.stringify({
            fromAccountId: selectedAccountId,
            toBank,
            toAccountNumber,
            amountCents: parsed,
            description,
            idempotencyKey: crypto.randomUUID(),
          }),
        }
      );
      setSuccess(
        `Transfer posted (${res.referenceCode}) for ${formatMoney(res.amountCents)}`
      );
      await loadAccounts();
      await loadTransactions(selectedAccountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="portal-stack">
      <div className="grid-2">
        {accounts.map((acc, idx) => {
          const isSelected = acc.id === selectedAccountId;
          const accountLabel =
            accounts.length > 1 ? `Account ${idx + 1}` : 'Account Balance';
          return (
            <div
              key={acc.id}
              className="card"
              onClick={() => setSelectedAccountId(acc.id)}
              style={{
                cursor: 'pointer',
                borderColor: isSelected ? 'var(--primary)' : 'var(--border)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  marginBottom: '0.5rem',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                  <Wallet size={16} color="#60a5fa" /> {accountLabel}
                </span>
                <span
                  className={`badge badge-${acc.status.toLowerCase()}`}
                >
                  {acc.status}
                </span>
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: 700 }}>
                {formatMoney(acc.balance_cents, acc.currency)}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '0.25rem' }}>
                Daily transfer limit: {formatMoney(acc.daily_transfer_limit_cents)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ArrowRightLeft size={18} color="#60a5fa" /> Send Transfer
        </h2>

        {error && <div className="alert-error" style={{ marginBottom: '0.85rem' }}>{error}</div>}
        {success && <div className="alert-success" style={{ marginBottom: '0.85rem' }}>{success}</div>}

        <form
          onSubmit={handleTransfer}
          className="transfer-form-grid"
        >
          <div>
            <label className="label">From Account</label>
            <select
              className="select"
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            >
              {accounts.map((acc, idx) => (
                <option key={acc.id} value={acc.id}>
                  {accounts.length > 1 ? `Account ${idx + 1}` : 'Account Balance'} — {formatMoney(acc.balance_cents)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Destination Bank / Platform</label>
            <select
              className="select"
              value={toBank}
              onChange={(e) => setToBank(e.target.value)}
            >
              {SUPPORTED_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank === 'CoreBank' ? 'CoreBank (Internal)' : bank}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">
              {toBank === 'PayPal'
                ? 'PayPal Email / Handle'
                : toBank === 'Cash App'
                ? 'Cash App $Cashtag'
                : 'To Account Number'}
            </label>
            <input
              className="input"
              required
              value={toAccountNumber}
              onChange={(e) => setToAccountNumber(e.target.value)}
              placeholder={
                toBank === 'CoreBank'
                  ? 'e.g. 1000000001'
                  : toBank === 'PayPal'
                  ? 'e.g. recipient@email.com'
                  : toBank === 'Cash App'
                  ? 'e.g. $username'
                  : 'Enter bank account number'
              }
            />
          </div>
          <div>
            <label className="label">Amount (USD)</label>
            <input
              className="input"
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amountDollars}
              onChange={(e) => setAmountDollars(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Description</label>
            <input
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <button className="btn" type="submit" disabled={submitting || !selectedAccountId}>
            {submitting ? 'Sending...' : 'Send Funds'}
          </button>
        </form>
      </div>

      <div className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.65rem',
            marginBottom: '0.85rem',
          }}
        >
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Account Ledger History</h2>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={transactions.length === 0}
              onClick={() => {
                const selectedAcc = accounts.find((a) => a.id === selectedAccountId);
                downloadCsv(
                  `statement-${selectedAcc?.account_number || 'account'}.csv`,
                  ['Date', 'Reference', 'Type', 'Direction', 'Amount', 'Balance After', 'Description'],
                  transactions.map((t) => [
                    new Date(t.created_at).toISOString(),
                    t.reference_code,
                    t.type,
                    t.direction,
                    (t.amount_cents / 100).toFixed(2),
                    (t.balance_after_cents / 100).toFixed(2),
                    t.description,
                  ])
                );
              }}
            >
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                loadAccounts();
                if (selectedAccountId) loadTransactions(selectedAccountId);
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Type</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Balance After</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--muted)', textAlign: 'center' }}>
                    No transactions yet.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => (
                  <tr key={t.entry_id}>
                    <td>{new Date(t.created_at).toLocaleString()}</td>
                    <td style={{ fontFamily: 'monospace' }}>{t.reference_code}</td>
                    <td>{t.type}</td>
                    <td>{t.description}</td>
                    <td
                      style={{
                        fontWeight: 600,
                        color: t.direction === 'CREDIT' ? '#6ee7b7' : '#fca5a5',
                      }}
                    >
                      {t.direction === 'CREDIT' ? '+' : '-'}
                      {formatMoney(t.amount_cents)}
                    </td>
                    <td>{formatMoney(t.balance_after_cents)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      <CustomerCareWidget isAuthenticated user={user} />
    </div>
  );
}
