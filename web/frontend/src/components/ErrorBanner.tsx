import { useEffect, useState } from 'react';
import { subscribeAppErrors, type AppDiagnosticError } from '../api';

const SCREEN_NAMES: Record<string, string> = {
  '/home': 'Dashboard',
  '/reception/patient-booking': 'New Patient Booking',
  '/search': 'Search Records',
  '/phlebotomy': 'Phlebotomy',
  '/results': 'Results',
  '/verify': 'Verification',
  '/worklist': 'WorkList',
  '/critical': 'Critical Results',
  '/consultants': 'References',
  '/lis': 'LIS',
  '/expenses': 'Expenses',
  '/inventory': 'Inventory',
  '/account-reports': 'Account Reports',
  '/reports': 'Reports',
  '/operators': 'Admin · Operators',
  '/collection-points': 'Admin · Collection Points',
  '/signature': 'Admin · Signature',
  '/lab-setting': 'Admin · Lab Setting',
  '/notification-settings': 'Admin · SMS/Email Settings',
  '/backup': 'Admin · Backup/Restore',
  '/delete-lab-data': 'Admin · Delete Lab Data',
  '/panels': 'Setting · Panels',
  '/panel-authorization': 'Setting · Panel Authorization',
  '/test-prices': 'Setting · Test Prices',
  '/test-packages': 'Setting · Test Packages',
  '/test-sequence': 'Setting · Test Sequence',
  '/formulas': 'Setting · Formulas',
  '/outsource-labs': 'Setting · Out Source Labs',
  '/test-setting': 'Setting · Test Setting',
  '/password': 'Change Password',
  '/online-report': 'Online Report',
};

function screenLabel(path: string): string {
  return SCREEN_NAMES[path] || path || 'Application';
}

export default function ErrorBanner() {
  const [items, setItems] = useState<AppDiagnosticError[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const push = (err: AppDiagnosticError) => {
      setItems((prev) => [err, ...prev].slice(0, 3));
      const ttl = err.kind === 'success' ? 1800 : 3000;
      window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== err.id));
      }, ttl);
    };
    const unsub = subscribeAppErrors(push);

    const onRuntimeError = (ev: ErrorEvent) => {
      push({
        id: `${Date.now()}-${Math.random()}`,
        kind: 'error',
        screen: window.location.pathname,
        method: 'UI',
        endpoint: 'Runtime',
        status: 0,
        message: ev.message || 'Unexpected UI error occurred.',
        hint: 'Reload the page or report this exact message to fix the component.',
        timestamp: new Date().toISOString(),
      });
    };
    const onUnhandled = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason as { message?: string } | string | undefined;
      const msg = typeof reason === 'string' ? reason : (reason?.message || 'Unhandled async operation failed.');
      push({
        id: `${Date.now()}-${Math.random()}`,
        kind: 'error',
        screen: window.location.pathname,
        method: 'ASYNC',
        endpoint: 'Promise',
        status: 0,
        message: msg,
        hint: 'Check network or action inputs and try again.',
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener('error', onRuntimeError);
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => {
      unsub();
      window.removeEventListener('error', onRuntimeError);
      window.removeEventListener('unhandledrejection', onUnhandled);
    };
  }, []);

  if (items.length === 0) return null;

  function dismiss(id: string) {
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  function copyItem(item: AppDiagnosticError) {
    const text = [
      `Screen: ${screenLabel(item.screen)} (${item.screen})`,
      `Feature: ${item.method} ${item.endpoint}`,
      `Status: ${item.status || 'Network/Client'}`,
      `Error: ${item.message}`,
      item.hint ? `Fix Hint: ${item.hint}` : '',
      `Time: ${item.timestamp}`,
    ].filter(Boolean).join('\n');
    void navigator.clipboard?.writeText(text);
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1800);
  }

  return (
    <div className="err-toast-stack" role="region" aria-live="polite" aria-label="Notifications">
      {items.map((item) => {
        if (item.kind === 'success') {
          return (
            <div key={item.id} className="err-toast-card is-success">
              <div className="ok-toast-row">
                <span className="ok-toast-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
                <span className="ok-toast-msg">{item.message}</span>
                <button
                  type="button"
                  className="err-toast-close"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss"
                >
                  ×
                </button>
              </div>
              <div className="toast-progress-track">
                <div className="toast-progress-bar is-success" style={{ animationDuration: '1.8s' }} />
              </div>
            </div>
          );
        }

        const isServer = item.status >= 500 || item.status === 0;
        return (
          <div key={item.id} className={`err-toast-card ${isServer ? 'is-critical' : 'is-warn'}`}>
            <div className="err-toast-head">
              <div className="err-toast-badges">
                <span className={`err-toast-badge ${isServer ? 'critical' : 'warn'}`}>
                  {item.status === 0 ? 'NETWORK / UI' : `HTTP ${item.status}`}
                </span>
                <span className="err-toast-screen">{screenLabel(item.screen)}</span>
              </div>
              <button
                type="button"
                className="err-toast-close"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>

            <div className="err-toast-endpoint">
              <code>{item.method} {item.endpoint}</code>
            </div>

            <p className="err-toast-msg">{item.message}</p>

            {item.hint && (
              <div className="err-toast-hint">
                <strong>Suggested fix:</strong> {item.hint}
              </div>
            )}

            <div className="err-toast-actions">
              <button type="button" className="err-toast-btn" onClick={() => copyItem(item)}>
                {copiedId === item.id ? 'Copied!' : 'Copy Details'}
              </button>
              <button type="button" className="err-toast-btn" onClick={() => dismiss(item.id)}>
                Dismiss
              </button>
            </div>

            <div className="toast-progress-track">
              <div className="toast-progress-bar is-error" style={{ animationDuration: '3s' }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
