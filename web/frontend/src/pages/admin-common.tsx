// Shared bits for the Phase 3 admin screens: pagination and the
// toast/error display used by every admin page.
import type { ReactNode } from 'react';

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
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pagination">
      <span>
        Showing {from}-{to} of {total}, Page {page} of {pages}
      </span>
      <span className="pagination-controls">
        <button type="button" className="btn-outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className="btn-outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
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

// A simple modal shell (same styling as the rest of the app).
export function Modal({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`modal${wide ? ' modal-wide' : ''}`}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
