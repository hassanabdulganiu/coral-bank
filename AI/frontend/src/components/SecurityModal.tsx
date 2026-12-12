import { FormEvent, useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import { apiFetch, AuthUser } from '../api';
import { PasswordInput } from './PasswordInput';

interface SecurityModalProps {
  user: AuthUser;
  onClose: () => void;
  onUserUpdated: (user: AuthUser) => void;
}

export function SecurityModal({
  user,
  onClose,
  onUserUpdated,
}: SecurityModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [totpSetup, setTotpSetup] = useState<{
    secret: string;
    otpauthUrl: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setSuccess('Password updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setBusy(false);
    }
  }

  async function handleStart2FA() {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ secret: string; otpauthUrl: string }>(
        '/auth/2fa/setup',
        { method: 'POST' }
      );
      setTotpSetup(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start 2FA setup');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify2FA(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setTotpSetup(null);
      setTotpCode('');
      onUserUpdated({ ...user, totpEnabled: true });
      setSuccess('Two-Factor Authentication (2FA) enabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid 2FA code');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await apiFetch('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword }),
      });
      setDisablePassword('');
      onUserUpdated({ ...user, totpEnabled: false });
      setSuccess('Two-Factor Authentication (2FA) disabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable 2FA');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
        zIndex: 70,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '460px',
          position: 'relative',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'none',
            border: 'none',
            color: 'var(--muted)',
            cursor: 'pointer',
          }}
        >
          <X size={18} />
        </button>

        <h2 style={{ marginTop: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ShieldCheck size={18} color="#60a5fa" /> Account Security
        </h2>

        {error && <div className="alert-error" style={{ marginBottom: '0.85rem' }}>{error}</div>}
        {success && <div className="alert-success" style={{ marginBottom: '0.85rem' }}>{success}</div>}

        <form onSubmit={handleChangePassword} style={{ display: 'grid', gap: '0.7rem', marginBottom: '1.25rem' }}>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <KeyRound size={15} /> Change Password
          </div>
          <PasswordInput
            required
            placeholder="Current Password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <PasswordInput
            required
            minLength={8}
            placeholder="New Password (min 8 characters)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <button className="btn" type="submit" disabled={busy}>
            Update Password
          </button>
        </form>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.5rem' }}>
            Two-Factor Authentication (TOTP){' '}
            <span className={`badge ${user.totpEnabled ? 'badge-active' : 'badge-frozen'}`}>
              {user.totpEnabled ? 'ENABLED' : 'OFF'}
            </span>
          </div>

          {user.totpEnabled ? (
            <form onSubmit={handleDisable2FA} style={{ display: 'grid', gap: '0.6rem' }}>
              <PasswordInput
                required
                placeholder="Confirm password to disable 2FA"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
              />
              <button className="btn btn-danger" type="submit" disabled={busy}>
                Disable 2FA
              </button>
            </form>
          ) : totpSetup ? (
            <form onSubmit={handleVerify2FA} style={{ display: 'grid', gap: '0.6rem' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                Add this secret to Google Authenticator / Authy:
              </div>
              <div
                style={{
                  fontFamily: 'monospace',
                  fontSize: '0.85rem',
                  background: 'var(--bg)',
                  padding: '0.5rem',
                  borderRadius: '6px',
                  wordBreak: 'break-all',
                }}
              >
                {totpSetup.secret}
              </div>
              <input
                className="input"
                required
                maxLength={6}
                placeholder="Enter 6-digit code to verify"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
              <button className="btn" type="submit" disabled={busy}>
                Verify &amp; Enable 2FA
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={handleStart2FA}
            >
              Setup Authenticator App (2FA)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
