import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  DollarSign,
  Download,
  FileText,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  Unlock,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Account,
  AdminTransaction,
  apiFetch,
  AuditLog,
  downloadCsv,
  EXTERNAL_BANKS,
  formatMoney,
  Role,
  SupportMessage,
} from '../api';

interface AdminDashboardProps {
  role: Role;
}

export function AdminDashboard({ role }: AdminDashboardProps) {
  const [tab, setTab] = useState<'accounts' | 'transactions' | 'support' | 'audit'>('accounts');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [treasury, setTreasury] = useState<{ account_number: string; balance_cents: number } | null>(null);
  const [transactions, setTransactions] = useState<AdminTransaction[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [demoBalanceCents, setDemoBalanceCents] = useState(0);
  const [demoAccountNumber, setDemoAccountNumber] = useState('');
  const [demoAddDollars, setDemoAddDollars] = useState('31500');
  const [demoSendBank, setDemoSendBank] = useState<string>(EXTERNAL_BANKS[0]);
  const [demoSendAccount, setDemoSendAccount] = useState('');
  const [demoSendDollars, setDemoSendDollars] = useState('');
  const [demoSendNote, setDemoSendNote] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);

  const canModifyAccounts = role === 'ADMIN';
  const canAdjustLimits = role === 'ADMIN';
  const canViewAudit = role === 'ADMIN' || role === 'AUDITOR';

  async function loadData(query = search) {
    setError(null);
    const qParam = query ? `?q=${encodeURIComponent(query)}` : '';
    const [accRes, txnRes, supRes] = await Promise.all([
      apiFetch<{ accounts: Account[]; treasury?: { account_number: string; balance_cents: number } | null }>(`/admin/accounts${qParam}`),
      apiFetch<{ transactions: AdminTransaction[] }>(`/admin/transactions${qParam}`),
      apiFetch<{ messages: SupportMessage[] }>('/admin/support'),
    ]);
    setAccounts(accRes.accounts);
    setTreasury(accRes.treasury ?? null);
    setTransactions(txnRes.transactions);
    setSupportMessages(supRes.messages);

    if (canViewAudit) {
      const auditRes = await apiFetch<{ logs: AuditLog[] }>('/admin/audit-logs');
      setAuditLogs(auditRes.logs);
    }

    if (canModifyAccounts) {
      const demoRes = await apiFetch<{ accountNumber: string; balanceCents: number }>('/admin/demo-wallet');
      setDemoAccountNumber(demoRes.accountNumber);
      setDemoBalanceCents(demoRes.balanceCents);
    }
  }

  useEffect(() => {
    loadData('').catch((e) => setError(e.message));
  }, [role]);

  async function handleToggleFreeze(acc: Account) {
    const nextStatus = acc.status === 'FROZEN' ? 'ACTIVE' : 'FROZEN';
    const reason = window.prompt(
      `Enter reason to set ${acc.account_number} to ${nextStatus}:`,
      nextStatus === 'FROZEN' ? 'Compliance review' : 'Review cleared'
    );
    if (!reason || reason.trim().length < 3) return;

    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/admin/accounts/${acc.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, reason: reason.trim() }),
      });
      setSuccess(`Account ${acc.account_number} updated to ${nextStatus}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  async function handleUpdateLimit(acc: Account) {
    const currentDollars = (acc.daily_transfer_limit_cents / 100).toFixed(2);
    const raw = window.prompt(
      `New daily transfer limit (USD) for ${acc.account_number}:`,
      currentDollars
    );
    if (raw === null) return;
    const cents = Math.round(Number(raw) * 100);
    if (!Number.isFinite(cents) || cents < 0) {
      setError('Invalid limit amount');
      return;
    }

    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/admin/accounts/${acc.id}/limit`, {
        method: 'PATCH',
        body: JSON.stringify({
          dailyTransferLimitCents: cents,
          reason: 'Admin limit adjustment',
        }),
      });
      setSuccess(
        `Daily limit for ${acc.account_number} set to ${formatMoney(cents)}`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Limit update failed');
    }
  }

  async function handleTreasuryOp(acc: Account, op: 'deposit' | 'withdraw') {
    const raw = window.prompt(
      `Enter ${op} amount (USD) for ${acc.account_number}:`,
      '100.00'
    );
    if (raw === null) return;
    const cents = Math.round(Number(raw) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setError('Invalid amount');
      return;
    }

    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ referenceCode: string }>(
        `/admin/accounts/${acc.id}/${op}`,
        {
          method: 'POST',
          body: JSON.stringify({
            amountCents: cents,
            description: `Staff ${op} (${role})`,
          }),
        }
      );
      setSuccess(
        `${op.toUpperCase()} posted (${res.referenceCode}) for ${formatMoney(cents)}`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${op} failed`);
    }
  }

  async function handleSupportReply(msg: SupportMessage) {
    const reply = window.prompt(
      `Reply to ${msg.sender_name} (${msg.sender_email}):`,
      msg.admin_reply || ''
    );
    if (!reply || reply.trim().length < 2) return;

    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/admin/support/${msg.id}/reply`, {
        method: 'PATCH',
        body: JSON.stringify({ reply: reply.trim(), status: 'RESOLVED' }),
      });
      setSuccess(`Replied to ${msg.sender_email} and marked RESOLVED`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply failed');
    }
  }

  async function handleCreateStaff() {
    const fullName = window.prompt('Staff member full name:');
    if (!fullName || fullName.trim().length < 2) return;
    const email = window.prompt('Staff email:');
    if (!email || !email.includes('@')) return;
    const password = window.prompt('Initial staff password (min 8 chars):');
    if (!password || password.length < 8) {
      setError('Staff password must be at least 8 characters');
      return;
    }

    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
        }),
      });
      setSuccess(`Staff observer account created for ${email.trim()}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create staff');
    }
  }

  async function handleResetUserPassword(acc: Account) {
    if (!acc.customer_id) return;
    const newPassword = window.prompt(
      `Enter new password (min 8 chars) for ${acc.customer_email}:`
    );
    if (!newPassword || newPassword.length < 8) {
      if (newPassword !== null) setError('Password must be at least 8 characters');
      return;
    }

    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/admin/users/${acc.customer_id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      setSuccess(`Password reset for ${acc.customer_email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    }
  }

  async function handleAddDemoMoney(amountDollarsOverride?: number) {
    const raw = amountDollarsOverride ?? Number(demoAddDollars);
    const cents = Math.round(raw * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setError('Enter a valid positive demo amount');
      return;
    }
    setError(null);
    setSuccess(null);
    setDemoBusy(true);
    try {
      const res = await apiFetch<{ referenceCode: string; balanceAfterCents: number }>(
        '/admin/demo-wallet/add',
        {
          method: 'POST',
          body: JSON.stringify({
            amountCents: cents,
            description: 'Admin dashboard demo funds top-up (Non-withdrawable)',
          }),
        }
      );
      setDemoBalanceCents(res.balanceAfterCents);
      setSuccess(`Added ${formatMoney(cents)} demo funds (${res.referenceCode}). Non-withdrawable.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add demo funds');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleSendDemoToBank(e: FormEvent) {
    e.preventDefault();
    const cents = Math.round(Number(demoSendDollars) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setError('Enter a valid positive transfer amount');
      return;
    }
    setError(null);
    setSuccess(null);
    setDemoBusy(true);
    try {
      const res = await apiFetch<{
        referenceCode: string;
        toBank: string;
        toAccountNumber: string;
        balanceAfterCents: number;
      }>('/admin/demo-wallet/send', {
        method: 'POST',
        body: JSON.stringify({
          toBank: demoSendBank,
          toAccountNumber: demoSendAccount,
          amountCents: cents,
          description: demoSendNote || 'Admin demo bank transfer',
        }),
      });
      setDemoBalanceCents(res.balanceAfterCents);
      setDemoSendAccount('');
      setDemoSendDollars('');
      setDemoSendNote('');
      setSuccess(
        `Demo transfer sent to ${res.toBank} (${res.toAccountNumber}) — Ref ${res.referenceCode}. Note: Non-withdrawable demo funds.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send demo transfer');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleUpdateTransactionDate(txn: AdminTransaction) {
    const currentLocal = new Date(txn.created_at).toISOString().slice(0, 16);
    const raw = window.prompt(
      `Enter new date/time (YYYY-MM-DD HH:MM or ISO) for ${txn.reference_code}:`,
      currentLocal.replace('T', ' ')
    );
    if (!raw) return;
    const parsedDate = new Date(raw.trim());
    if (Number.isNaN(parsedDate.getTime())) {
      setError('Invalid date/time format. Use e.g. 2026-12-15 14:30');
      return;
    }

    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/admin/transactions/${txn.id}/date`, {
        method: 'PATCH',
        body: JSON.stringify({ createdAt: parsedDate.toISOString() }),
      });
      setSuccess(`Updated date for ${txn.reference_code} to ${parsedDate.toLocaleString()}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update transaction date');
    }
  }

  const openSupportCount = supportMessages.filter((m) => m.status === 'OPEN').length;

  const totalCustomerBalance = accounts.reduce(
    (sum, a) => sum + a.balance_cents,
    0
  );
  const frozenCount = accounts.filter((a) => a.status === 'FROZEN').length;

  return (
    <div className="portal-stack">
      <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {treasury && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="label">Admin Treasury Reserve</div>
              {canModifyAccounts && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                  onClick={async () => {
                    const raw = window.prompt('Amount to add to Admin Treasury (USD):', '100000');
                    if (raw === null) return;
                    const cents = Math.round(Number(raw) * 100);
                    if (!Number.isFinite(cents) || cents <= 0) {
                      setError('Invalid amount');
                      return;
                    }
                    setError(null);
                    setSuccess(null);
                    try {
                      await apiFetch('/admin/treasury/fund', {
                        method: 'POST',
                        body: JSON.stringify({ amountCents: cents, description: 'Admin treasury funding' }),
                      });
                      setSuccess(`Added ${formatMoney(cents)} to Admin Treasury Reserve`);
                      await loadData();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to fund treasury');
                    }
                  }}
                >
                  + Fund
                </button>
              )}
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 700, color: '#60a5fa' }}>
              {formatMoney(treasury.balance_cents)}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
              Treasury Acct #{treasury.account_number}
            </div>
          </div>
        )}
        <div className="card">
          <div className="label">Total Customer Liabilities</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 700 }}>
            {formatMoney(totalCustomerBalance)}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            Across {accounts.length} customer accounts
          </div>
        </div>
        <div className="card">
          <div className="label">Account &amp; Ledger Status</div>
          <div style={{ fontSize: '1.65rem', fontWeight: 700 }}>
            {transactions.length} Transactions
          </div>
          <div style={{ fontSize: '0.8rem', color: frozenCount > 0 ? '#fcd34d' : 'var(--muted)' }}>
            {frozenCount} frozen account{frozenCount === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {canModifyAccounts && (
        <div className="card" style={{ borderColor: 'rgba(251, 191, 36, 0.35)' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginBottom: '1rem',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Wallet size={18} color="#fbbf24" />
                <strong style={{ fontSize: '1.05rem' }}>Admin Demo Wallet</strong>
                <span className="badge badge-frozen">NON-WITHDRAWABLE DEMO FUNDS</span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '0.25rem' }}>
                Wallet {demoAccountNumber || 'DEMO'} · Add demo funds (e.g. $31,500) and simulate sending to any external bank. Funds are not withdrawable.
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="label" style={{ marginBottom: '0.15rem' }}>Demo Balance</div>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#fbbf24' }}>
                {formatMoney(demoBalanceCents)}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.65rem',
              alignItems: 'center',
              paddingBottom: '1rem',
              marginBottom: '1rem',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <button
              type="button"
              className="btn"
              disabled={demoBusy}
              onClick={() => handleAddDemoMoney(31500)}
            >
              <DollarSign size={15} /> + Add $31,500 Demo
            </button>
            <input
              className="input"
              type="number"
              min="1"
              step="0.01"
              style={{ width: '160px' }}
              value={demoAddDollars}
              onChange={(e) => setDemoAddDollars(e.target.value)}
              placeholder="Custom USD"
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={demoBusy}
              onClick={() => handleAddDemoMoney()}
            >
              Add Custom Demo Amount
            </button>
          </div>

          <form
            onSubmit={handleSendDemoToBank}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '0.75rem',
              alignItems: 'end',
            }}
          >
            <div>
              <label className="label">Destination Bank</label>
              <select
                className="select"
                value={demoSendBank}
                onChange={(e) => setDemoSendBank(e.target.value)}
              >
                {EXTERNAL_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Recipient Account / Handle</label>
              <input
                className="input"
                required
                value={demoSendAccount}
                onChange={(e) => setDemoSendAccount(e.target.value)}
                placeholder="Account #, email, or $tag"
              />
            </div>
            <div>
              <label className="label">Amount (USD)</label>
              <input
                className="input"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={demoSendDollars}
                onChange={(e) => setDemoSendDollars(e.target.value)}
                placeholder="e.g. 5000.00"
              />
            </div>
            <div>
              <label className="label">Description</label>
              <input
                className="input"
                value={demoSendNote}
                onChange={(e) => setDemoSendNote(e.target.value)}
                placeholder="Demo payout note"
              />
            </div>
            <button type="submit" className="btn" disabled={demoBusy}>
              <Send size={14} /> {demoBusy ? 'Sending...' : 'Send to Bank (Demo)'}
            </button>
          </form>
        </div>
      )}

      <div
        className="card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.75rem',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${tab === 'accounts' ? '' : 'btn-secondary'}`}
            onClick={() => setTab('accounts')}
          >
            <Users size={15} /> Customer Accounts
          </button>
          <button
            type="button"
            className={`btn ${tab === 'transactions' ? '' : 'btn-secondary'}`}
            onClick={() => setTab('transactions')}
          >
            <Activity size={15} /> All Transactions
          </button>
          <button
            type="button"
            className={`btn ${tab === 'support' ? '' : 'btn-secondary'}`}
            onClick={() => setTab('support')}
          >
            <MessageSquare size={15} /> Customer Care
            {openSupportCount > 0 && (
              <span className="badge badge-frozen" style={{ marginLeft: '0.25rem' }}>
                {openSupportCount}
              </span>
            )}
          </button>
          {canViewAudit && (
            <button
              type="button"
              className={`btn ${tab === 'audit' ? '' : 'btn-secondary'}`}
              onClick={() => setTab('audit')}
            >
              <FileText size={15} /> Audit Logs
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 0 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: '0.65rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--muted)',
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: '2rem', width: '100%' }}
              placeholder="Search account, email, ref..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadData(search);
              }}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadData(search)}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          {canModifyAccounts && (
            <button
              type="button"
              className="btn"
              onClick={handleCreateStaff}
            >
              <UserPlus size={14} /> + Add Staff
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {success && <div className="alert-success">{success}</div>}

      {tab === 'accounts' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Account #</th>
                <th>Customer</th>
                <th>Type</th>
                <th>Balance</th>
                <th>Daily Limit</th>
                <th>Status</th>
                {canModifyAccounts && <th>Controls</th>}
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc) => (
                <tr key={acc.id}>
                  <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                    {acc.account_number}
                  </td>
                  <td>
                    <div>{acc.customer_name || '—'}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {acc.customer_email}
                    </div>
                  </td>
                  <td>{acc.account_type}</td>
                  <td style={{ fontWeight: 600 }}>
                    {formatMoney(acc.balance_cents, acc.currency)}
                  </td>
                  <td>{formatMoney(acc.daily_transfer_limit_cents, acc.currency)}</td>
                  <td>
                    <span className={`badge badge-${acc.status.toLowerCase()}`}>
                      {acc.status}
                    </span>
                  </td>
                  {canModifyAccounts && (
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`btn ${
                            acc.status === 'FROZEN' ? 'btn-success' : 'btn-danger'
                          }`}
                          style={{ padding: '0.3rem 0.55rem', fontSize: '0.75rem' }}
                          onClick={() => handleToggleFreeze(acc)}
                        >
                          {acc.status === 'FROZEN' ? (
                            <>
                              <Unlock size={13} /> Unfreeze
                            </>
                          ) : (
                            <>
                              <Lock size={13} /> Freeze
                            </>
                          )}
                        </button>
                        {canAdjustLimits && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.3rem 0.55rem', fontSize: '0.75rem' }}
                            onClick={() => handleUpdateLimit(acc)}
                          >
                            <Sliders size={13} /> Limit
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem 0.55rem', fontSize: '0.75rem' }}
                          onClick={() => handleTreasuryOp(acc, 'deposit')}
                        >
                          <DollarSign size={13} /> +Deposit
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem 0.55rem', fontSize: '0.75rem' }}
                          onClick={() => handleTreasuryOp(acc, 'withdraw')}
                        >
                          -Withdraw
                        </button>
                        {acc.customer_id && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '0.3rem 0.55rem', fontSize: '0.75rem' }}
                            onClick={() => handleResetUserPassword(acc)}
                          >
                            <KeyRound size={13} /> Reset PW
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'transactions' && (
        <div className="card table-wrap">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.75rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={transactions.length === 0}
              onClick={() =>
                downloadCsv(
                  'corebank-transactions.csv',
                  ['Date', 'Reference', 'Type', 'Debit Account', 'Credit Account', 'Amount', 'Initiated By', 'Description'],
                  transactions.map((t) => [
                    new Date(t.created_at).toISOString(),
                    t.reference_code,
                    t.type,
                    t.debit_account_number,
                    t.credit_account_number,
                    (t.amount_cents / 100).toFixed(2),
                    t.initiated_by_email,
                    t.description,
                  ])
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Type</th>
                <th>Debit Account</th>
                <th>Credit Account</th>
                <th>Amount</th>
                <th>Initiated By</th>
                <th>Description</th>
                {canModifyAccounts && <th>Controls</th>}
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td>{new Date(t.created_at).toLocaleString()}</td>
                  <td style={{ fontFamily: 'monospace' }}>{t.reference_code}</td>
                  <td>{t.type}</td>
                  <td style={{ fontFamily: 'monospace' }}>
                    {t.debit_account_number || '—'}
                  </td>
                  <td style={{ fontFamily: 'monospace' }}>
                    {t.credit_account_number || '—'}
                  </td>
                  <td style={{ fontWeight: 600 }}>
                    {formatMoney(t.amount_cents, t.currency)}
                  </td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    {t.initiated_by_email || 'system'}
                  </td>
                  <td>{t.description}</td>
                  {canModifyAccounts && (
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                        onClick={() => handleUpdateTransactionDate(t)}
                      >
                        Edit Date
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'support' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Customer</th>
                <th>Subject &amp; Message</th>
                <th>Status</th>
                <th>Admin Reply</th>
                {canModifyAccounts && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {supportMessages.length === 0 ? (
                <tr>
                  <td colSpan={canModifyAccounts ? 6 : 5} style={{ color: 'var(--muted)', textAlign: 'center' }}>
                    No customer care messages yet.
                  </td>
                </tr>
              ) : (
                supportMessages.map((msg) => (
                  <tr key={msg.id}>
                    <td>{new Date(msg.created_at).toLocaleString()}</td>
                    <td>
                      <div>{msg.sender_name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                        {msg.sender_email}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{msg.subject}</div>
                      <div style={{ fontSize: '0.84rem', color: '#cbd5e1' }}>
                        {msg.message}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          msg.status === 'RESOLVED'
                            ? 'badge-active'
                            : msg.status === 'OPEN'
                            ? 'badge-frozen'
                            : 'badge-role'
                        }`}
                      >
                        {msg.status}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.84rem' }}>
                      {msg.admin_reply || '—'}
                    </td>
                    {canModifyAccounts && (
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem' }}
                          onClick={() => handleSupportReply(msg)}
                        >
                          {msg.admin_reply ? 'Update Reply' : 'Reply'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="card table-wrap">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.75rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                color: 'var(--muted)',
                fontSize: '0.82rem',
              }}
            >
              <ShieldAlert size={15} /> Immutable append-only audit log
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={auditLogs.length === 0}
              onClick={() =>
                downloadCsv(
                  'corebank-audit-logs.csv',
                  ['Timestamp', 'Actor', 'Role', 'Action', 'Target Type', 'Target ID', 'Metadata', 'IP'],
                  auditLogs.map((l) => [
                    new Date(l.created_at).toISOString(),
                    l.actor_email || 'anonymous',
                    l.actor_role,
                    l.action,
                    l.target_type,
                    l.target_id,
                    JSON.stringify(l.metadata),
                    l.ip_address,
                  ])
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.created_at).toLocaleString()}</td>
                  <td>{log.actor_email || 'anonymous'}</td>
                  <td>
                    <span className="badge badge-role">{log.actor_role}</span>
                  </td>
                  <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                    {log.action}
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
                    {log.target_type}: {log.target_id.slice(0, 12)}
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '0.78rem' }}>
                    {JSON.stringify(log.metadata)}
                  </td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    {log.ip_address}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
