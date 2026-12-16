import { useEffect, useState } from 'react';
import { KeyRound, Landmark, LogOut, ShieldCheck, ShoppingBag } from 'lucide-react';
import {
  apiFetch,
  AuthUser,
  getStoredToken,
  setStoredToken,
} from './api';
import { AdminDashboard } from './components/AdminDashboard';
import { CustomerLanding } from './components/CustomerLanding';
import { CustomerPortal } from './components/CustomerPortal';
import { LoginView } from './components/LoginView';
import { Marketplace } from './components/Marketplace';
import { SecurityModal } from './components/SecurityModal';

type Portal = 'customer' | 'staff' | 'admin' | 'market';

function getPortalFromPath(): Portal {
  if (window.location.pathname.startsWith('/market')) return 'market';
  if (window.location.pathname.startsWith('/admin')) return 'admin';
  if (window.location.pathname.startsWith('/staff')) return 'staff';
  return 'customer';
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [portal, setPortal] = useState<Portal>(getPortalFromPath);
  const [checkingSession, setCheckingSession] = useState(true);
  const [securityOpen, setSecurityOpen] = useState(false);

  useEffect(() => {
    const onPopState = () => setPortal(getPortalFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }
    apiFetch<{ user: AuthUser }>('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setCheckingSession(false));
  }, []);

  function navigatePortal(next: Portal) {
    const targetPath =
      next === 'market'
        ? '/market'
        : next === 'admin'
        ? '/admin'
        : next === 'staff'
        ? '/staff'
        : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPortal(next);
  }

  function handleLoginSuccess(loggedInUser: AuthUser) {
    setUser(loggedInUser);
    if (loggedInUser.role === 'ADMIN') navigatePortal('admin');
    else if (loggedInUser.role === 'CUSTOMER') navigatePortal('customer');
    else navigatePortal('staff');
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
  }

  if (checkingSession) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
        Loading CoreBank...
      </div>
    );
  }

  if (portal === 'market') {
    return (
      <Marketplace
        user={user}
        onBack={() => {
          if (!user) navigatePortal('customer');
          else if (user.role === 'ADMIN') navigatePortal('admin');
          else if (user.role === 'CUSTOMER') navigatePortal('customer');
          else navigatePortal('staff');
        }}
      />
    );
  }

  if (!user) {
    if (portal === 'customer') {
      return (
        <CustomerLanding
          onNavigateStaff={() => navigatePortal('staff')}
          onNavigateAdmin={() => navigatePortal('admin')}
          onNavigateMarket={() => navigatePortal('market')}
          onSuccess={handleLoginSuccess}
        />
      );
    }

    return (
      <LoginView
        portal={portal}
        onNavigatePortal={navigatePortal}
        onSuccess={handleLoginSuccess}
      />
    );
  }

  const isOperations = user.role !== 'CUSTOMER';

  return (
    <div>
      <header
        style={{
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)',
        }}
      >
        <div className="container app-header-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {isOperations ? (
              <ShieldCheck size={22} color={user.role === 'ADMIN' ? '#fbbf24' : '#60a5fa'} />
            ) : (
              <Landmark size={22} color="#60a5fa" />
            )}
            <strong style={{ fontSize: '1.1rem' }}>
              {user.role === 'ADMIN'
                ? 'CoreBank Admin'
                : isOperations
                ? 'CoreBank Staff (Observe Only)'
                : 'CoreBank'}
            </strong>
            {isOperations && <span className="badge badge-role">{user.role}</span>}
          </div>

          <div className="app-header-actions">
            <label
              title="Click to update profile picture"
              style={{
                width: 36,
                height: 36,
                borderRadius: '999px',
                overflow: 'hidden',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#1e293b',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: '#93c5fd',
                flexShrink: 0,
              }}
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                user.fullName
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()
              )}
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    const img = new Image();
                    img.onload = async () => {
                      const maxDim = 320;
                      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                      const canvas = document.createElement('canvas');
                      canvas.width = Math.round(img.width * scale);
                      canvas.height = Math.round(img.height * scale);
                      const ctx = canvas.getContext('2d');
                      if (!ctx) return;
                      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
                      try {
                        const res = await apiFetch<{ avatarUrl: string | null }>('/auth/avatar', {
                          method: 'POST',
                          body: JSON.stringify({ avatarUrl: dataUrl }),
                        });
                        setUser((prev) => (prev ? { ...prev, avatarUrl: res.avatarUrl } : prev));
                      } catch (err) {
                        window.alert(err instanceof Error ? err.message : 'Failed to upload avatar');
                      }
                    };
                    if (typeof reader.result === 'string') {
                      img.src = reader.result;
                    }
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            <span className="app-user-label" style={{ fontSize: '0.875rem', color: 'var(--muted)' }}>
              {user.fullName} ({user.email})
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigatePortal('market')}
            >
              <ShoppingBag size={15} /> Marketplace
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSecurityOpen(true)}
            >
              <KeyRound size={15} /> Security
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLogout}
            >
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {isOperations ? <AdminDashboard role={user.role} /> : <CustomerPortal user={user} />}
      </main>

      {securityOpen && (
        <SecurityModal
          user={user}
          onClose={() => setSecurityOpen(false)}
          onUserUpdated={setUser}
        />
      )}
    </div>
  );
}

export default App;
