import { FormEvent, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Landmark,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, AuthUser, setStoredToken } from '../api';
import { CustomerCareWidget } from './CustomerCareWidget';
import { PasswordInput } from './PasswordInput';

interface CustomerLandingProps {
  onNavigateStaff: () => void;
  onNavigateAdmin: () => void;
  onSuccess: (user: AuthUser) => void;
}

const LOAN_PRODUCTS = [
  {
    id: 'home-mortgage',
    title: 'Home Mortgage Loans',
    rate: 'From 5.75% APR',
    summary:
      'Fixed and adjustable-rate residential mortgages with transparent closing costs and fast pre-approval.',
  },
  {
    id: 'personal',
    title: 'Personal Loans',
    rate: 'From 7.25% APR',
    summary:
      'Unsecured personal financing for major life expenses, debt consolidation, or unexpected needs.',
  },
  {
    id: 'working-capital',
    title: 'Working Capital Loans',
    rate: 'Flexible Terms',
    summary:
      'Short-term liquidity to cover payroll, inventory, and day-to-day business operations smoothly.',
  },
  {
    id: 'investment-property',
    title: 'Investment Property Loans',
    rate: 'Up to 80% LTV',
    summary:
      'Tailored financing for rental properties, multi-family units, and real estate portfolio growth.',
  },
  {
    id: 'commercial-real-estate',
    title: 'Commercial Real Estate Loans',
    rate: 'Custom Amortizations',
    summary:
      'Long-term capital for purchasing, refinancing, or expanding commercial buildings and facilities.',
  },
  {
    id: 'business-term',
    title: 'Business Term Loans',
    rate: 'Predictable Monthly Payments',
    summary:
      'Lump-sum business financing for equipment purchases, expansion, and strategic investments.',
  },
];

const TRUST_PILLARS = [
  {
    title: 'Atomic Double-Entry Ledger',
    body: 'Every transfer and deposit is recorded in balanced debit and credit entries with zero rounding errors.',
  },
  {
    title: '2FA & Account Protection',
    body: 'Optional TOTP two-factor authentication, rate-limited logins, and instant account freeze controls.',
  },
  {
    title: 'Full Audit Transparency',
    body: 'Every account action is tracked in an immutable audit log with real-time statement CSV exports.',
  },
  {
    title: 'Direct Customer Care',
    body: 'Message our support team anytime from the chat widget and track responses directly in your portal.',
  },
];

export function CustomerLanding({
  onNavigateStaff,
  onNavigateAdmin,
  onSuccess,
}: CustomerLandingProps) {
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null);
  const [loansMenuOpen, setLoansMenuOpen] = useState(false);
  const [selectedLoanId, setSelectedLoanId] = useState<string>('home-mortgage');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!authModal) return;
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

      if (authModal === 'register' && !verificationToken) {
        const res = await apiFetch<{ verificationToken: string }>(
          '/auth/register/send-code',
          {
            method: 'POST',
            body: JSON.stringify({ email }),
          }
        );
        setVerificationToken(res.verificationToken);
        return;
      }

      const endpoint =
        authModal === 'login' ? '/auth/login' : '/auth/register';
      const body =
        authModal === 'login'
          ? { email, password, portal: 'customer' }
          : { email, password, fullName, verificationCode, verificationToken };
      const data = await apiFetch<{
        token?: string;
        user?: AuthUser;
        requires2FA?: boolean;
        tempToken?: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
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

  function openModal(mode: 'login' | 'register') {
    setError(null);
    setTempToken(null);
    setTwoFactorCode('');
    setVerificationToken(null);
    setVerificationCode('');
    setAuthModal(mode);
  }

  function scrollToSection(id: string) {
    setLoansMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function handleSelectLoan(loanId: string) {
    setSelectedLoanId(loanId);
    scrollToSection('loans');
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#eef1f5',
        color: '#1b1b3a',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Navigation */}
      <header
        style={{
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          position: 'sticky',
          top: 0,
          zIndex: 20,
        }}
      >
        <div
          style={{
            maxWidth: '1200px',
            margin: '0 auto',
            padding: '0.9rem 1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1.5rem',
          }}
        >
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('home');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.55rem',
              fontWeight: 800,
              fontSize: '1.15rem',
              color: '#1b1b3a',
              textDecoration: 'none',
            }}
          >
            <Landmark size={22} color="#ff5a36" />
            <span>Coral Banks</span>
          </a>

          <nav
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1.75rem',
              fontSize: '0.82rem',
              fontWeight: 700,
              letterSpacing: '0.03em',
              color: '#1b1b3a',
              position: 'relative',
            }}
          >
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('home');
              }}
              style={{ color: 'inherit', textDecoration: 'none' }}
            >
              HOME
            </a>

            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setLoansMenuOpen((v) => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  font: 'inherit',
                  letterSpacing: 'inherit',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: 0,
                }}
              >
                LOANS <ChevronDown size={13} />
              </button>

              {loansMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '2.1rem',
                    left: 0,
                    width: '270px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    boxShadow: '0 14px 30px rgba(15, 23, 42, 0.14)',
                    padding: '0.4rem 0',
                    zIndex: 40,
                  }}
                >
                  {LOAN_PRODUCTS.map((loan) => (
                    <button
                      key={loan.id}
                      type="button"
                      onClick={() => handleSelectLoan(loan.id)}
                      style={{
                        display: 'block',
                        width: '100%',
                        textAlign: 'left',
                        background: 'none',
                        border: 'none',
                        padding: '0.6rem 1rem',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        color: '#1b1b3a',
                        cursor: 'pointer',
                      }}
                    >
                      {loan.title.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <a
              href="#contact"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('contact');
              }}
              style={{ color: '#475569', textDecoration: 'none' }}
            >
              CONTACT
            </a>
          </nav>

          <button
            type="button"
            onClick={() => openModal('login')}
            style={{
              background: '#1c1b3a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '4px',
              padding: '0.6rem 1.45rem',
              fontSize: '0.82rem',
              fontWeight: 700,
              letterSpacing: '0.04em',
              cursor: 'pointer',
            }}
          >
            LOGIN
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section
        id="home"
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          overflow: 'hidden',
          background: '#eef1f5',
          minHeight: '560px',
        }}
      >
        <img
          src="/hero-woman-books.jpg"
          alt="Smiling customer holding books"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'right center',
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(90deg, rgba(238,241,245,0.96) 0%, rgba(238,241,245,0.82) 45%, rgba(238,241,245,0.05) 75%)',
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            maxWidth: '1200px',
            width: '100%',
            margin: '0 auto',
            padding: '4rem 1.5rem',
          }}
        >
          <div style={{ maxWidth: '580px' }}>
            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(2.2rem, 4.4vw, 3.35rem)',
                lineHeight: 1.15,
                fontWeight: 800,
                color: '#1c1b3a',
                letterSpacing: '-0.02em',
              }}
            >
              Daily Life&apos;s Finances
              <br />
              <span style={{ color: '#ff5a36' }}>Re-imagined</span> For All
            </h1>

            <p
              style={{
                marginTop: '1.35rem',
                marginBottom: '2.1rem',
                fontSize: '1.02rem',
                lineHeight: 1.65,
                color: '#334155',
                maxWidth: '500px',
              }}
            >
              Coral Banks continues to simplify and improve the financial aspect
              of today&apos;s world bit by bit through modern technologies and
              community involvement.
            </p>

            <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => openModal('register')}
                style={{
                  background: '#1c1b3a',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '0.95rem 1.9rem',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  cursor: 'pointer',
                  boxShadow: '0 8px 20px rgba(28, 27, 58, 0.18)',
                }}
              >
                OPEN ACCOUNT NOW
              </button>
              <button
                type="button"
                onClick={() => openModal('login')}
                style={{
                  background: '#ffffff',
                  color: '#1c1b3a',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  padding: '0.95rem 1.5rem',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  letterSpacing: '0.05em',
                  cursor: 'pointer',
                }}
              >
                CUSTOMER SIGN IN
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Loans Section */}
      <section
        id="loans"
        style={{
          background: '#ffffff',
          padding: '4rem 1.5rem',
          borderTop: '1px solid #e2e8f0',
        }}
      >
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          <div style={{ marginBottom: '2rem' }}>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: '#ff5a36',
                textTransform: 'uppercase',
              }}
            >
              Lending Solutions
            </div>
            <h2
              style={{
                margin: '0.35rem 0 0',
                fontSize: '1.85rem',
                color: '#1c1b3a',
              }}
            >
              Loans Built Around Your Goals
            </h2>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: '1.25rem',
            }}
          >
            {LOAN_PRODUCTS.map((loan) => {
              const isSelected = loan.id === selectedLoanId;
              return (
                <div
                  key={loan.id}
                  onClick={() => setSelectedLoanId(loan.id)}
                  style={{
                    background: isSelected ? '#f8fafc' : '#ffffff',
                    border: isSelected
                      ? '2px solid #ff5a36'
                      : '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '1.4rem',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.9rem',
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        color: '#ff5a36',
                        marginBottom: '0.35rem',
                      }}
                    >
                      {loan.rate}
                    </div>
                    <h3
                      style={{
                        margin: '0 0 0.5rem',
                        fontSize: '1.08rem',
                        color: '#1c1b3a',
                      }}
                    >
                      {loan.title}
                    </h3>
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.9rem',
                        color: '#475569',
                        lineHeight: 1.55,
                      }}
                    >
                      {loan.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openModal('register');
                    }}
                    style={{
                      alignSelf: 'flex-start',
                      background: '#1c1b3a',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      padding: '0.55rem 1rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Apply Now
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Why Should You Trust Coral Banks Section */}
      <section
        id="trust"
        style={{
          background: '#eef1f5',
          padding: '4rem 1.5rem',
          borderTop: '1px solid #e2e8f0',
        }}
      >
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          <div style={{ maxWidth: '640px', marginBottom: '2.2rem' }}>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: '#ff5a36',
                textTransform: 'uppercase',
              }}
            >
              Security &amp; Reliability
            </div>
            <h2
              style={{
                margin: '0.35rem 0 0.65rem',
                fontSize: '1.85rem',
                color: '#1c1b3a',
              }}
            >
              Why Should You Trust Coral Banks?
            </h2>
            <p style={{ margin: 0, color: '#475569', fontSize: '0.96rem' }}>
              Built on a verifiable double-entry ledger with strict access
              controls so your balances and transactions remain accurate and
              protected.
            </p>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: '1.25rem',
            }}
          >
            {TRUST_PILLARS.map((item) => (
              <div
                key={item.title}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '1.35rem',
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    padding: '0.45rem',
                    borderRadius: '8px',
                    background: 'rgba(255, 90, 54, 0.12)',
                    color: '#ff5a36',
                    marginBottom: '0.75rem',
                  }}
                >
                  <CheckCircle2 size={20} />
                </div>
                <h3
                  style={{
                    margin: '0 0 0.45rem',
                    fontSize: '1.02rem',
                    color: '#1c1b3a',
                  }}
                >
                  {item.title}
                </h3>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.88rem',
                    color: '#475569',
                    lineHeight: 1.55,
                  }}
                >
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact Section */}
      <section
        id="contact"
        style={{
          background: '#ffffff',
          padding: '3.5rem 1.5rem',
          borderTop: '1px solid #e2e8f0',
        }}
      >
        <div
          style={{
            maxWidth: '1200px',
            margin: '0 auto',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1.5rem',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: '#ff5a36',
                textTransform: 'uppercase',
              }}
            >
              Contact Coral Banks
            </div>
            <h2 style={{ margin: '0.35rem 0 0.45rem', fontSize: '1.6rem', color: '#1c1b3a' }}>
              Need Assistance? Reach Out Anytime
            </h2>
            <p style={{ margin: 0, color: '#475569', fontSize: '0.94rem' }}>
              Email our team directly or use the live Customer Care chat button
              in the bottom-right corner.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <a
              href="mailto:ashtonkingsley16@gmail.com"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.55rem',
                background: '#eef1f5',
                color: '#1c1b3a',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                padding: '0.8rem 1.25rem',
                fontWeight: 700,
                fontSize: '0.9rem',
                textDecoration: 'none',
              }}
            >
              <Mail size={18} color="#ff5a36" />
              ashtonkingsley16@gmail.com
            </a>
            <button
              type="button"
              onClick={() => openModal('register')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: '#1c1b3a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '0.85rem 1.35rem',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: 'pointer',
              }}
            >
              <ShieldCheck size={17} /> Sign Up
            </button>
          </div>
        </div>
      </section>

      {/* Bottom dark navy accent bar */}
      <footer
        style={{
          background: '#1c1b3a',
          color: '#cbd5e1',
          padding: '0.95rem 1.5rem',
          fontSize: '0.8rem',
        }}
      >
        <div
          style={{
            maxWidth: '1200px',
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <span>© {new Date().getFullYear()} Coral Banks. All rights reserved.</span>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <button
              type="button"
              onClick={onNavigateStaff}
              style={{
                background: 'none',
                border: 'none',
                color: '#94a3b8',
                fontSize: '0.78rem',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Staff Observer Portal →
            </button>
            <button
              type="button"
              onClick={onNavigateAdmin}
              style={{
                background: 'none',
                border: 'none',
                color: '#94a3b8',
                fontSize: '0.78rem',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Admin Portal →
            </button>
          </div>
        </div>
      </footer>

      {/* Sign In / Open Account Modal */}
      {authModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.25rem',
            zIndex: 50,
          }}
          onClick={() => setAuthModal(null)}
        >
          <div
            className="card"
            style={{
              width: '100%',
              maxWidth: '420px',
              background: '#111827',
              color: '#f1f5f9',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setAuthModal(null)}
              style={{
                position: 'absolute',
                top: '1rem',
                right: '1rem',
                background: 'none',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', paddingRight: '1.5rem' }}>
              <button
                type="button"
                className={`btn ${authModal === 'login' ? '' : 'btn-secondary'}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => openModal('login')}
              >
                <Lock size={15} /> Sign In
              </button>
              <button
                type="button"
                className={`btn ${authModal === 'register' ? '' : 'btn-secondary'}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => openModal('register')}
              >
                <UserPlus size={15} /> Sign Up
              </button>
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
                  {authModal === 'register' && (
                    <div>
                      <label className="label">Full Name</label>
                      <input
                        className="input"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jane Doe"
                      />
                    </div>
                  )}

                  <div>
                    <label className="label">Email</label>
                    <input
                      className="input"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </div>

                  <div>
                    <label className="label">Password</label>
                    <PasswordInput
                      required
                      autoComplete={
                        authModal === 'register' ? 'new-password' : 'current-password'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                    />
                    {authModal === 'register' && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: '0.35rem' }}>
                        Must be 8+ characters with uppercase, lowercase, and a special character.
                      </div>
                    )}
                  </div>
                </>
              )}

              {authModal === 'register' && verificationToken && (
                <div>
                  <label className="label">
                    Verification Code (sent to {email})
                  </label>
                  <input
                    className="input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit code"
                  />
                </div>
              )}

              <button
                className="btn"
                type="submit"
                disabled={loading}
                style={{ justifyContent: 'center', marginTop: '0.25rem' }}
              >
                {loading
                  ? 'Processing...'
                  : tempToken
                  ? 'Verify 2FA Code'
                  : authModal === 'login'
                  ? 'Sign In'
                  : verificationToken
                  ? 'Verify & Create Account'
                  : 'Create Account'}
              </button>
            </form>
          </div>
        </div>
      )}

      <CustomerCareWidget isAuthenticated={false} />
    </div>
  );
}
