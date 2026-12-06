// Shared bits for the Phase 3 admin screens: pagination and the
// toast/error display used by every admin page.
import { useEffect, type ReactNode } from 'react';

export function PageMessages({ toast, error }: { toast: string; error: string }) {
  return (
    <>
      {toast && <p className="toast ok" role="status">{toast}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

export function Pagination({
  page, pages, total, pageSize, onPage, onPageSize,
}: {
  page: number; pages: number; total: number; pageSize: number;
  onPage: (p: number) => void; onPageSize: (n: number) => void;
}) {
  const totalPages = Math.max(1, pages);
  const safePage = Math.min(page, totalPages);
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(total, safePage * pageSize);
  return (
    <div className="pagination">
      <span>
        {total === 0 ? 'No records' : `Showing ${from}-${to} of ${total}, Page ${safePage} of ${totalPages}`}
      </span>
      <span className="pagination-controls">
        <button type="button" className="btn-outline" disabled={safePage <= 1} onClick={() => onPage(safePage - 1)}>Previous</button>
        <button type="button" className="btn-outline" disabled={safePage >= totalPages || total === 0} onClick={() => onPage(safePage + 1)}>Next</button>
        <label>
          Per page
          <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </span>
    </div>
  );
}

// A simple modal shell (supports Escape & backdrop click when onClose is provided).
export function Modal({
  title, children, wide, onClose,
}: {
  title: string; children: ReactNode; wide?: boolean; onClose?: () => void;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (onClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modal${wide ? ' modal-wide' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {onClose && (
            <button type="button" className="inv-modal-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
