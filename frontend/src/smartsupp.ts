import type { AuthUser } from './api';

declare global {
  interface Window {
    _smartsupp?: Record<string, unknown>;
    smartsupp?: ((...args: unknown[]) => void) & { _: unknown[] };
  }
}

const SMARTSUPP_KEY = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env?.VITE_SMARTSUPP_KEY;

const SMARTSUPP_CHAT_URL = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env?.VITE_SMARTSUPP_CHAT_URL;

export function isSmartsuppConfigured(): boolean {
  return Boolean(SMARTSUPP_KEY || SMARTSUPP_CHAT_URL);
}

export function initSmartsupp(user?: AuthUser | null): void {
  if (!SMARTSUPP_KEY) return;

  if (!window.smartsupp) {
    window._smartsupp = window._smartsupp || {};
    window._smartsupp.key = SMARTSUPP_KEY;

    const s = function (...args: unknown[]) {
      s._.push(args);
    } as ((...args: unknown[]) => void) & { _: unknown[] };
    s._ = [];
    window.smartsupp = s;
    window.smartsupp('chat:hide');

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.async = true;
    script.charset = 'utf-8';
    script.src = 'https://www.smartsuppchat.com/loader.js';
    document.head.appendChild(script);
  }

  if (user && window.smartsupp) {
    window.smartsupp('name', user.fullName);
    window.smartsupp('email', user.email);
  }
}

export function openSmartsuppChat(topic?: string): boolean {
  if (SMARTSUPP_KEY && window.smartsupp) {
    window.smartsupp('chat:show');
    window.smartsupp('chat:open');
    if (topic) {
      window.smartsupp('chat:message', `Hello, I need help with: ${topic}`);
    }
    return true;
  }

  if (SMARTSUPP_CHAT_URL) {
    window.open(SMARTSUPP_CHAT_URL, '_blank', 'noopener,noreferrer');
    return true;
  }

  return false;
}
