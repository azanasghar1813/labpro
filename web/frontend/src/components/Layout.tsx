import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { api, getConnectionMode, subscribeConnectionMode, type ConnectionMode } from '../api';

// Sidebar — Phase 5: Dashboard, the Phase 1 clinical screens, Reports
// and the Phase 3 admin/settings screens, plus the Phase 5 screens
// (Phlebotomy, References, LIS, Expenses, Inventory, Account Reports,
// Support, SMS/Email Settings, Backup, Delete Lab Data, Subscription),
// each permission-gated. Per the no-skip rule, a menu item that leads
// nowhere is a dead button and is not allowed, so the sidebar grows phase
// by phase as later phases add their real screens. The dev-only
// /components gallery is deliberately NOT in this menu.
const MENU: { to: string; label: string; permission: string }[] = [
  { to: '/home', label: 'Dashboard', permission: 'Dashboard' },
  { to: '/reception/patient-booking', label: 'New Patient', permission: 'Reception' },
  { to: '/search', label: 'Search', permission: 'Search' },
  { to: '/results', label: 'Results', permission: 'Result Entry' },
  { to: '/verify', label: 'Verification', permission: 'Verification' },
  { to: '/worklist', label: 'WorkList', permission: 'WorkList' },
  { to: '/critical', label: 'Critical', permission: 'Critical' },
  { to: '/phlebotomy', label: 'Phlebotomy', permission: 'Phlebotomy' },
  { to: '/consultants', label: 'References', permission: 'Consultant' },
  { to: '/lis', label: 'LIS', permission: 'Result Entry' },
  { to: '/expenses', label: 'Expenses', permission: 'Expenses' },
  { to: '/inventory', label: 'Inventory', permission: 'Inventory' },
  { to: '/account-reports', label: 'Account Reports', permission: 'Account Reports' },
  { to: '/support', label: 'Support', permission: 'Support' },
  { to: '/reports', label: 'Reports', permission: 'Reports' },
  { to: '/operators', label: 'Operators', permission: 'Operator' },
  { to: '/collection-points', label: 'Collection Points', permission: 'Collection Point' },
  { to: '/panels', label: 'Panels', permission: 'Panel' },
  { to: '/panel-authorization', label: 'Panel Authorization', permission: 'Panel' },
  { to: '/test-prices', label: 'Test Prices', permission: 'Test Setting' },
  { to: '/test-setting', label: 'Test Setting', permission: 'Test Setting' },
  { to: '/test-packages', label: 'Test Packages', permission: 'Test Setting' },
  { to: '/test-sequence', label: 'Test Sequence', permission: 'Test Setting' },
  { to: '/formulas', label: 'Formulas', permission: 'Test Setting' },
  { to: '/outsource-labs', label: 'Out Source Labs', permission: 'Test Setting' },
  { to: '/signature', label: 'Signature', permission: 'Signature' },
  { to: '/lab-setting', label: 'Lab Setting', permission: 'Lab Setting' },
  { to: '/notification-settings', label: 'SMS / Email Settings', permission: 'Setting' },
  { to: '/backup', label: 'Backup / Restore', permission: 'Admin Panel' },
  { to: '/delete-lab-data', label: 'Delete Lab Data', permission: 'Admin Panel' },
  { to: '/subscription-expired', label: 'Subscription', permission: 'Dashboard' },
  { to: '/password', label: 'Password', permission: 'Password' },
];

interface QuickResult {
  patient_id: number;
  mrn: string;
  full_name: string;
  phone: string | null;
  case_id: string | null;
  status: string | null;
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, hasPermission } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<QuickResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [connMode, setConnMode] = useState<ConnectionMode>(getConnectionMode());
  const navigate = useNavigate();

  useEffect(() => subscribeConnectionMode(setConnMode), []);

  const visibleMenu = MENU.filter((item) => hasPermission(item.permission));

  async function runQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const data = await api.get<{ results: QuickResult[] }>(`/search/quick?q=${encodeURIComponent(query.trim())}`);
      setResults(data.results);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="app-shell">
      {!collapsed && (
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 3h6" />
                <path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" />
                <path d="M7.5 14.5h9" />
              </svg>
            </span>
            <span>Lab<span className="brand-accent">Pro</span></span>
          </div>
          <nav aria-label="Main navigation">
            {visibleMenu.map((item) => (
              <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                {item.label}
              </NavLink>
            ))}
            {visibleMenu.length === 0 && <p className="nav-empty">No screens available for your role.</p>}
          </nav>
          <div className="sidebar-user">
            <div className="sidebar-avatar" aria-hidden="true">
              {(user?.userid || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{user?.userid}</div>
              <div className="sidebar-user-role">{user?.role}</div>
            </div>
          </div>
        </aside>
      )}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn" onClick={() => setCollapsed((c) => !c)} aria-label="Toggle menu">☰</button>
          <span className="topbar-title">LabPro</span>
          <form className="quick-search" onSubmit={runQuickSearch}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Quick Search — name, phone, MRN or case ID"
              aria-label="Quick Search"
            />
            <button type="submit" disabled={searching}>{searching ? '…' : 'Search'}</button>
            {results !== null && (
              <div className="quick-results">
                {results.length === 0 ? (
                  <div className="quick-result">No matching patient or case found.</div>
                ) : (
                  results.map((r) => (
                    <button
                      key={`${r.patient_id}-${r.case_id ?? 'none'}`}
                      type="button"
                      className="quick-result"
                      onClick={() => {
                        setResults(null);
                        // Quick Search filters the Search screen to the
                        // matching row (name / phone / MRN / case ID).
                        navigate(`/search?quick=${encodeURIComponent(r.case_id || r.full_name)}`);
                      }}
                    >
                      {r.full_name} — MRN {r.mrn}
                      {r.case_id ? ` — Case ${r.case_id} (${r.status})` : ' — no case yet'}
                    </button>
                  ))
                )}
                <button type="button" className="quick-close" onClick={() => setResults(null)}>Close</button>
              </div>
            )}
          </form>
          <span
            className={
              connMode === 'online'
                ? 'conn-pill conn-online'
                : connMode === 'offline-agent'
                  ? 'conn-pill conn-offline-agent'
                  : 'conn-pill conn-offline'
            }
            title={
              connMode === 'online'
                ? 'Connected to Cloud Server'
                : connMode === 'offline-agent'
                  ? 'Internet offline — running on Local LabPro Agent (auto-syncs when online)'
                  : 'Internet offline — no Local Agent detected'
            }
          >
            <span className="conn-dot" aria-hidden="true" />
            {connMode === 'online' ? 'Online' : connMode === 'offline-agent' ? 'Offline (Agent)' : 'Offline'}
          </span>
          <button className="btn-outline" onClick={logout}>Logout</button>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
