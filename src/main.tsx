import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { clearSessionData, crashText, isChunkLoadError } from './utils/crashRecovery.ts';
import { claimGuestIdentity } from './utils/guestIdentity.ts';

// Code-split: /admin must not download the 3D game bundle (and the game does not carry the admin page).
const isAdminRoute = /^\/admin\/?$/.test(window.location.pathname);
// Requested at once, so it downloads while the guest id is settled. Nothing in it reads that id before rendering.
const chunk = isAdminRoute ? import('./components/AdminPage.tsx') : import('./App.tsx');
chunk.catch(() => {}); // a failed load is reported by the error boundary, through `lazy`
const Root = lazy(() => chunk);

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      errorMsg: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown) {
    console.error('RootErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      let lang: string | null = null;
      try {
        lang = localStorage.getItem('werewolf_lang');
      } catch {
        // storage blocked: default language
      }
      const text = crashText(lang);
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: 'var(--bg)',
            color: 'var(--fg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            fontFamily: 'sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: '420px',
              backgroundColor: 'var(--surface)',
              border: '2px solid var(--accent)',
              borderRadius: '20px',
              padding: '24px',
              textAlign: 'center',
            }}
          >
            <h2 style={{ color: 'var(--accent)', margin: '0 0 8px', fontSize: '18px' }}>
              {text.title}
            </h2>
            <p style={{ color: 'var(--fg-muted)', fontSize: '13px', marginBottom: '16px' }}>
              {text.body}
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  if (!isChunkLoadError(this.state.errorMsg)) clearSessionData(localStorage, sessionStorage);
                } catch {
                  // ignore
                }
                // Must be a real reload: React.lazy caches a rejected import, so re-rendering fails again.
                window.location.reload();
              }}
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--bg)',
                fontWeight: 800,
                border: 'none',
                borderRadius: '12px',
                padding: '10px 20px',
                cursor: 'pointer',
              }}
            >
              {text.button}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// The game reads its guest id synchronously on first render, so it is settled before that (the admin page has none).
void (isAdminRoute ? Promise.resolve() : claimGuestIdentity()).finally(() =>
  createRoot(document.getElementById('root')!).render(
    <RootErrorBoundary>
      <Suspense fallback={null}>
        <Root />
      </Suspense>
    </RootErrorBoundary>
  )
);
