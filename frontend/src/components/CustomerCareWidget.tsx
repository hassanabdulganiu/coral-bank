import { FormEvent, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CreditCard,
  Landmark,
  MessageCircle,
  Send,
  X,
} from 'lucide-react';
import { apiFetch, AuthUser, SupportMessage } from '../api';
import { initSmartsupp, isSmartsuppConfigured, openSmartsuppChat } from '../smartsupp';

interface CustomerCareWidgetProps {
  isAuthenticated?: boolean;
  user?: AuthUser | null;
}

type SupportStep = 'menu' | 'branch' | 'card' | 'bank' | 'chat';

const CARD_PAYMENT_URL = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env?.VITE_CARD_PAYMENT_URL;

export function CustomerCareWidget({
  isAuthenticated = false,
  user = null,
}: CustomerCareWidgetProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'new' | 'tickets'>('new');
  const [step, setStep] = useState<SupportStep>('menu');
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [tickets, setTickets] = useState<SupportMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadMyTickets() {
    if (!isAuthenticated) return;
    try {
      const res = await apiFetch<{ messages: SupportMessage[] }>('/support/my');
      setTickets(res.messages);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    initSmartsupp(user);
  }, [user]);

  useEffect(() => {
    if (open && isAuthenticated && view === 'tickets') {
      loadMyTickets();
    }
  }, [open, isAuthenticated, view]);

  function startCustomerCare(defaultSubject: string) {
    if (isSmartsuppConfigured() && openSmartsuppChat(defaultSubject || undefined)) {
      setOpen(false);
      return;
    }
    setSubject(defaultSubject);
    setStep('chat');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSending(true);
    try {
      await apiFetch('/support', {
        method: 'POST',
        body: JSON.stringify({
          ...(isAuthenticated ? {} : { senderName, senderEmail }),
          subject,
          message,
        }),
      });
      setSubject('');
      setMessage('');
      setFeedback('Message sent to Customer Care. Our team will reply shortly.');
      if (isAuthenticated) {
        await loadMyTickets();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        right: '1rem',
        bottom: 'max(1rem, env(safe-area-inset-bottom))',
        zIndex: 60,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
      }}
    >
      {open && (
        <div
          className="card"
          style={{
            width: '340px',
            maxWidth: 'calc(100vw - 2rem)',
            maxHeight: 'calc(100dvh - 5.5rem)',
            overflowY: 'auto',
            marginBottom: '0.75rem',
            background: '#111827',
            color: '#f1f5f9',
            boxShadow: '0 20px 45px rgba(0, 0, 0, 0.45)',
            padding: '1rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.75rem',
            }}
          >
            <div>
              <strong style={{ fontSize: '0.95rem' }}>Customer Care</strong>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                Direct support from CoreBank staff
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                background: 'none',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
          </div>

          {isAuthenticated && (
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.75rem' }}>
              <button
                type="button"
                className={`btn ${view === 'new' ? '' : 'btn-secondary'}`}
                style={{ flex: 1, fontSize: '0.78rem', padding: '0.4rem', justifyContent: 'center' }}
                onClick={() => setView('new')}
              >
                New Message
              </button>
              <button
                type="button"
                className={`btn ${view === 'tickets' ? '' : 'btn-secondary'}`}
                style={{ flex: 1, fontSize: '0.78rem', padding: '0.4rem', justifyContent: 'center' }}
                onClick={() => setView('tickets')}
              >
                My Tickets
              </button>
            </div>
          )}

          {view === 'new' ? (
            step === 'menu' ? (
              <div style={{ display: 'grid', gap: '0.55rem' }}>
                <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginBottom: '0.15rem' }}>
                  Please choose an option before contacting Customer Care:
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '0.65rem 0.75rem' }}
                  onClick={() => setStep('branch')}
                >
                  <Building2 size={16} color="#60a5fa" />
                  <span>Go to the Bank (Visit Branch)</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '0.65rem 0.75rem' }}
                  onClick={() => setStep('card')}
                >
                  <CreditCard size={16} color="#fbbf24" />
                  <span>Pay with Mastercard (Secure Checkout)</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '0.65rem 0.75rem' }}
                  onClick={() => setStep('bank')}
                >
                  <Landmark size={16} color="#6ee7b7" />
                  <span>Pay to the Bank (Direct Transfer)</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCustomerCare('')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#93c5fd',
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    textAlign: 'left',
                    padding: '0.25rem 0',
                    textDecoration: 'underline',
                  }}
                >
                  {isSmartsuppConfigured()
                    ? 'Open Smartsupp Live Chat directly →'
                    : 'Skip & message Customer Care directly →'}
                </button>
              </div>
            ) : step === 'branch' ? (
              <div style={{ display: 'grid', gap: '0.65rem', fontSize: '0.84rem' }}>
                <button
                  type="button"
                  onClick={() => setStep('menu')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: 0,
                    fontSize: '0.78rem',
                  }}
                >
                  <ArrowLeft size={14} /> Back to options
                </button>
                <div style={{ background: '#1e293b', borderRadius: '8px', padding: '0.75rem', color: '#cbd5e1' }}>
                  <strong style={{ color: '#f1f5f9', display: 'block', marginBottom: '0.3rem' }}>
                    Visit a Coral Banks Branch
                  </strong>
                  Bring a valid government-issued ID and your account number to any branch desk for in-person assistance.
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'center' }}
                  onClick={() => startCustomerCare('Branch Visit Assistance')}
                >
                  Contact Customer Care
                </button>
              </div>
            ) : step === 'card' ? (
              <div style={{ display: 'grid', gap: '0.65rem', fontSize: '0.84rem' }}>
                <button
                  type="button"
                  onClick={() => setStep('menu')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: 0,
                    fontSize: '0.78rem',
                  }}
                >
                  <ArrowLeft size={14} /> Back to options
                </button>
                <div style={{ background: '#1e293b', borderRadius: '8px', padding: '0.75rem', color: '#cbd5e1' }}>
                  <strong style={{ color: '#f1f5f9', display: 'block', marginBottom: '0.3rem' }}>
                    Mastercard Payment (Hosted Checkout)
                  </strong>
                  For your security, card details are never entered or stored in chat. Use our hosted payment processor or request a secure checkout link from Customer Care.
                </div>
                {CARD_PAYMENT_URL ? (
                  <a
                    href={CARD_PAYMENT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                    style={{ justifyContent: 'center', textDecoration: 'none' }}
                  >
                    <CreditCard size={15} /> Open Secure Mastercard Checkout
                  </a>
                ) : null}
                <button
                  type="button"
                  className={CARD_PAYMENT_URL ? 'btn btn-secondary' : 'btn'}
                  style={{ justifyContent: 'center' }}
                  onClick={() => startCustomerCare('Mastercard Payment Link Request')}
                >
                  {CARD_PAYMENT_URL ? 'Message Customer Care' : 'Request Payment Link via Customer Care'}
                </button>
              </div>
            ) : step === 'bank' ? (
              <div style={{ display: 'grid', gap: '0.65rem', fontSize: '0.84rem' }}>
                <button
                  type="button"
                  onClick={() => setStep('menu')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: 0,
                    fontSize: '0.78rem',
                  }}
                >
                  <ArrowLeft size={14} /> Back to options
                </button>
                <div style={{ background: '#1e293b', borderRadius: '8px', padding: '0.75rem', color: '#cbd5e1' }}>
                  <strong style={{ color: '#f1f5f9', display: 'block', marginBottom: '0.3rem' }}>
                    Pay to the Bank
                  </strong>
                  Send a bank transfer using your Coral Banks account number as reference, then message Customer Care with your transfer reference code.
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'center' }}
                  onClick={() => startCustomerCare('Bank Payment Confirmation')}
                >
                  Contact Customer Care
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.6rem' }}>
                <button
                  type="button"
                  onClick={() => setStep('menu')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: 0,
                    fontSize: '0.78rem',
                  }}
                >
                  <ArrowLeft size={14} /> Back to options
                </button>
                {error && <div className="alert-error">{error}</div>}
                {feedback && <div className="alert-success">{feedback}</div>}

                {!isAuthenticated && (
                  <>
                    <input
                      className="input"
                      required
                      placeholder="Your Name"
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                    />
                    <input
                      className="input"
                      type="email"
                      required
                      placeholder="Your Email"
                      value={senderEmail}
                      onChange={(e) => setSenderEmail(e.target.value)}
                    />
                  </>
                )}

                <input
                  className="input"
                  required
                  placeholder="Subject (e.g. Account question)"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
                <textarea
                  className="input"
                  required
                  rows={3}
                  placeholder="How can we help?"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  style={{ resize: 'vertical' }}
                />
                <button
                  type="submit"
                  className="btn"
                  disabled={sending}
                  style={{ justifyContent: 'center' }}
                >
                  <Send size={14} /> {sending ? 'Sending...' : 'Send Message'}
                </button>
              </form>
            )
          ) : (
            <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'grid', gap: '0.6rem' }}>
              {tickets.length === 0 ? (
                <div style={{ color: '#94a3b8', fontSize: '0.82rem', textAlign: 'center', padding: '1rem 0' }}>
                  No support messages yet.
                </div>
              ) : (
                tickets.map((t) => (
                  <div
                    key={t.id}
                    style={{
                      background: '#1e293b',
                      borderRadius: '8px',
                      padding: '0.65rem',
                      fontSize: '0.8rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                      <strong>{t.subject}</strong>
                      <span className="badge badge-role">{t.status}</span>
                    </div>
                    <div style={{ color: '#cbd5e1' }}>{t.message}</div>
                    {t.admin_reply && (
                      <div
                        style={{
                          marginTop: '0.45rem',
                          paddingTop: '0.45rem',
                          borderTop: '1px solid #334155',
                          color: '#6ee7b7',
                        }}
                      >
                        <strong>Support Reply:</strong> {t.admin_reply}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.5rem',
          background: '#1d72f3',
          color: '#ffffff',
          border: 'none',
          borderRadius: '999px',
          padding: '0.7rem 1.2rem',
          fontSize: '0.88rem',
          fontWeight: 700,
          cursor: 'pointer',
          boxShadow: '0 8px 24px rgba(29, 114, 243, 0.45)',
        }}
      >
        <span>Chat</span>
        <MessageCircle size={18} />
      </button>
    </div>
  );
}
