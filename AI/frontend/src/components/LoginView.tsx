import { FormEvent, useState } from 'react';
import { Eye, ShieldCheck } from 'lucide-react';
import { apiFetch, AuthUser, setStoredToken } from '../api';
import { PasswordInput } from './PasswordInput';

interface LoginViewProps {
  portal: 'staff' | 'admin';
  onNavigatePortal: (portal: 'customer' | 'staff' | 'admin') => void;
  onSuccess: (user: AuthUser) => void;
}

export function LoginView({
  portal,
  onNavigatePortal,
  onSuccess,
}: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isAdminPortal = portal === 'admin';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (tempToken) {
        const data = await apiFetch<{ token: string; user: AuthUser }>(
          '/auth/login/2fa',
          {
            method: 'POST',
            body: JSON.stringify({ tempToken, code: twoFactorCode }),
          }
        );
        setStoredToken(data.token);
        onSuccess(data.user);
        return;
      }

      const data = await apiFetch<{
        token?: string;
        user?: AuthUser;
        requires2FA?: boolean;
        tempToken?: string;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, portal }),
      });

      if (data.requires2FA && data.tempToken) {
        setTempToken(data.tempToken);
        return;
      }
      if (data.token && data.user) {
        setStoredToken(data.token);
        onSuccess(data.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: '420px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            marginBottom: '1.25rem',
          }}
        >
          <div
            style={{
              background: isAdminPortal
                ? 'rgba(245, 158, 11, 0.16)'
                : 'rgba(59, 130, 246, 0.18)',
              padding: '0.55rem',
              borderRadius: '10px',
              color: isAdminPortal ? '#fbbf24' : '#60a5fa',
            }}
          >
            {isAdminPortal ? <ShieldCheck size={24} /> : <Eye size={24} />}
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.25rem' }}>
              {isAdminPortal ? 'CoreBank Admin' : 'CoreBank Staff'}
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)' }}>
              {isAdminPortal
                ? 'Private Administrator Control Portal'
                : 'Read-Only Staff Observation Portal'}
            </p>
          </div>
        </div>

        {error && (
          <div className="alert-error" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
          {tempToken ? (
            <div>
              <label className="label">6-Digit 2FA Authenticator Code</label>
              <input
                className="input"
                type="text"
                required
                maxLength={6}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                placeholder="123456"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="label">
                  {isAdminPortal ? 'Administrator Email' : 'Staff Email'}
                </label>
                <input
                  className="input"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    isAdminPortal ? 'admin@corebank.local' : 'staff@corebank.local'
                  }
                />
              </div>

              <div>
                <label className="label">Password</label>
                <PasswordInput
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
            </>
          )}

          <button
            className="btn"
            type="submit"
            disabled={loading}
            style={{ justifyContent: 'center', marginTop: '0.25rem' }}
          >
            {loading
              ? 'Verifying...'
              : tempToken
              ? 'Verify 2FA Code'
              : isAdminPortal
              ? 'Sign In as Administrator'
              : 'Sign In to Observe'}
          </button>
        </form>

        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '0.9rem',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setError(null);
              setEmail('');
              setPassword('');
              onNavigatePortal('customer');
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--muted)',
              fontSize: '0.8rem',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            ← Customer Banking
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setEmail('');
              setPassword('');
              onNavigatePortal(isAdminPortal ? 'staff' : 'admin');
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--muted)',
              fontSize: '0.8rem',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            {isAdminPortal ? 'Staff Portal →' : 'Admin Portal →'}
          </button>
        </div>
      </div>
    </div>
  );
}
