import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { api, getConnectionMode, subscribeConnectionMode, type ConnectionMode } from '../api';
import QuickSearchModal from './QuickSearchModal';
import ErrorBanner from './ErrorBanner';

interface MenuItem {
  to: string;
  label: string;
  permission: string;
  icon: string;
}

const PRIMARY_MENU: MenuItem[] = [
  { to: '/home', label: 'Dashboard', permission: 'Dashboard', icon: 'dashboard' },
  { to: '/reception/patient-booking', label: 'New Patient', permission: 'Reception', icon: 'user-plus' },
  { to: '/search', label: 'Search', permission: 'Search', icon: 'search' },
  { to: '/phlebotomy', label: 'Phlebotomy', permission: 'Phlebotomy', icon: 'droplet' },
  { to: '/results', label: 'Results', permission: 'Result Entry', icon: 'clipboard' },
  { to: '/verify', label: 'Verification', permission: 'Verification', icon: 'check' },
  { to: '/worklist', label: 'WorkList', permission: 'WorkList', icon: 'list' },
  { to: '/critical', label: 'Critical', permission: 'Critical', icon: 'alert' },
  { to: '/consultants', label: 'References', permission: 'Consultant', icon: 'book' },
  { to: '/lis', label: 'LIS', permission: 'Result Entry', icon: 'database' },
  { to: '/expenses', label: 'Expenses', permission: 'Expenses', icon: 'wallet' },
  { to: '/inventory', label: 'Inventory', permission: 'Inventory', icon: 'box' },
  { to: '/reports', label: 'Reports', permission: 'Reports', icon: 'file' },
];

const ADMIN_MENU: MenuItem[] = [
  { to: '/collection-points', label: 'Collection Points', permission: 'Collection Point', icon: 'pin' },
  { to: '/signature', label: 'Signature', permission: 'Signature', icon: 'pen' },
  { to: '/lab-setting', label: 'Lab Setting', permission: 'Lab Setting', icon: 'sliders' },
  { to: '/operators', label: 'Operators', permission: 'Operator', icon: 'shield' },
  { to: '/notification-settings', label: 'SMS / Email Settings', permission: 'Setting', icon: 'bell' },
  { to: '/backup', label: 'Backup / Restore', permission: 'Admin Panel', icon: 'database' },
  { to: '/delete-lab-data', label: 'Delete Lab Data', permission: 'Admin Panel', icon: 'trash' },
  { to: '/subscription-expired', label: 'Subscription', permission: 'Dashboard', icon: 'card' },
];

const ACCOUNT_REPORTS_ITEM: MenuItem = {
  to: '/account-reports',
  label: 'Account Reports',
  permission: 'Account Reports',
  icon: 'chart',
};

const SETTING_MENU: MenuItem[] = [
  { to: '/panels', label: 'Panels', permission: 'Panel', icon: 'layers' },
  { to: '/test-prices', label: 'Test Prices', permission: 'Test Setting', icon: 'tag' },
  { to: '/panel-authorization', label: 'Panel Authorization', permission: 'Panel', icon: 'shield' },
  { to: '/test-packages', label: 'Test Packages', permission: 'Test Setting', icon: 'box' },
  { to: '/test-sequence', label: 'Test Sequence', permission: 'Test Setting', icon: 'list' },
  { to: '/formulas', label: 'Formulas', permission: 'Test Setting', icon: 'sliders' },
  { to: '/outsource-labs', label: 'Out Source Labs', permission: 'Test Setting', icon: 'building' },
  { to: '/test-setting', label: 'Test Setting', permission: 'Test Setting', icon: 'flask' },
  { to: '/password', label: 'Password', permission: 'Password', icon: 'key' },
];

function MenuIcon({ name }: { name: string }) {
  const p = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'dashboard':
      return <svg {...p}><path d="M12 13l4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /><circle cx="12" cy="14" r="1.5" /></svg>;
    case 'user-plus':
      return <svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>;
    case 'search':
      return <svg {...p}><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>;
    case 'droplet':
      return <svg {...p}><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" /></svg>;
    case 'clipboard':
      return <svg {...p}><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><path d="M9 14l2 2 4-4" /></svg>;
    case 'check':
      return <svg {...p}><path d="M20 6 9 17l-5-5" /><path d="m22 10-7.5 7.5" /></svg>;
    case 'list':
      return <svg {...p}><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>;
    case 'alert':
      return <svg {...p} className="nav-icon-warn"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>;
    case 'book':
      return <svg {...p}><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" /></svg>;
    case 'database':
      return <svg {...p}><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5v14a9 3 0 0 0 18 0V5" /><path d="M3 12a9 3 0 0 0 18 0" /></svg>;
    case 'wallet':
      return <svg {...p}><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>;
    case 'box':
      return <svg {...p}><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></svg>;
    case 'chart':
      return <svg {...p}><path d="M3 3v18h18" /><path d="m19 9-5 5-4-4-3 3" /></svg>;
    case 'file':
      return <svg {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></svg>;
    case 'shield':
      return <svg {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /></svg>;
    case 'pin':
      return <svg {...p}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>;
    case 'layers':
      return <svg {...p}><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>;
    case 'tag':
      return <svg {...p}><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" /><path d="M7 7h.01" /></svg>;
    case 'flask':
      return <svg {...p}><path d="M9 3h6" /><path d="M10 3v6l-4.5 7.5A2 2 0 0 0 7.2 19.5h9.6a2 2 0 0 0 1.7-3L14 9V3" /></svg>;
    case 'sliders':
      return <svg {...p}><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /></svg>;
    case 'building':
      return <svg {...p}><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M9 22v-4h6v4" /><path d="M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01" /></svg>;
    case 'pen':
      return <svg {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
    case 'gear':
      return <svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></svg>;
    case 'bell':
      return <svg {...p}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>;
    case 'trash':
      return <svg {...p}><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>;
    case 'headset':
      return <svg {...p}><path d="M4 13v-2a8 8 0 0 1 16 0v2" /><rect x="2" y="12" width="4" height="6" rx="1.5" /><rect x="18" y="12" width="4" height="6" rx="1.5" /><path d="M20 18a3 3 0 0 1-3 3h-3" /></svg>;
    case 'card':
      return <svg {...p}><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>;
    default:
      return <svg {...p}><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6" /><path d="m15.5 7.5 3 3L22 7l-3-3" /></svg>;
  }
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, hasPermission } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 900 : false,
  );
  const [openAdmin, setOpenAdmin] = useState(() =>
    ADMIN_MENU.some((m) => location.pathname.startsWith(m.to)),
  );
  const [openSetting, setOpenSetting] = useState(() =>
    SETTING_MENU.some((m) => location.pathname.startsWith(m.to)),
  );
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('labpro_theme') === 'dark' ? 'dark' : 'light';
  });
  const [connMode, setConnMode] = useState<ConnectionMode>(getConnectionMode());
  const [labName, setLabName] = useState('Tayyaba Medical Centre & Clinical Laboratory');

  useEffect(() => subscribeConnectionMode(setConnMode), []);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      window.localStorage.setItem('labpro_theme', theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ name?: string }>('/lab-settings')
      .then((d) => {
        if (!cancelled && d?.name) setLabName(d.name);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickSearch(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visiblePrimary = PRIMARY_MENU.filter((item) => hasPermission(item.permission));
  const visibleAdmin = ADMIN_MENU.filter((item) => hasPermission(item.permission));
  const showAccountReports = hasPermission(ACCOUNT_REPORTS_ITEM.permission);
  const visibleSetting = SETTING_MENU.filter((item) => hasPermission(item.permission));
  const totalVisible = visiblePrimary.length + visibleAdmin.length + (showAccountReports ? 1 : 0) + visibleSetting.length;

  useEffect(() => {
    if (ADMIN_MENU.some((m) => location.pathname.startsWith(m.to))) setOpenAdmin(true);
    if (SETTING_MENU.some((m) => location.pathname.startsWith(m.to))) setOpenSetting(true);
  }, [location.pathname]);

  function renderLink(item: MenuItem) {
    return (
      <NavLink
        key={item.to}
        to={item.to}
        title={item.label}
        className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}
        onClick={() => {
          if (window.innerWidth <= 900) setCollapsed(true);
        }}
      >
        <span className="nav-icon"><MenuIcon name={item.icon} /></span>
        <span className="nav-label">{item.label}</span>
      </NavLink>
    );
  }

  return (
    <div className={collapsed ? 'app-shell is-collapsed' : 'app-shell'}>
      {!collapsed && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setCollapsed(true)}
        />
      )}
      <aside className={collapsed ? 'sidebar collapsed' : 'sidebar'}>
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            <img src="/logo.png" alt="" className="brand-logo-img" />
          </span>
          <span className="brand-text">Lab<span className="brand-accent">Pro</span></span>
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setCollapsed(true)}
            aria-label="Close menu"
          >
            ×
          </button>
        </div>
        <nav aria-label="Main navigation">
          {visiblePrimary.map(renderLink)}

          {visibleAdmin.length > 0 && (
            <div className="nav-group">
              <button
                type="button"
                className={`nav-item nav-group-btn ${openAdmin ? 'is-open' : ''}`}
                aria-expanded={openAdmin}
                title="Admin"
                onClick={() => {
                  if (collapsed) {
                    setCollapsed(false);
                    setOpenAdmin(true);
                  } else {
                    setOpenAdmin((v) => !v);
                  }
                }}
              >
                <span className="nav-icon"><MenuIcon name="shield" /></span>
                <span className="nav-label">Admin</span>
                <span className={`nav-group-chevron ${openAdmin ? 'is-open' : ''}`} aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </button>
              {openAdmin && (
                <div className="nav-group-items">
                  {visibleAdmin.map(renderLink)}
                </div>
              )}
            </div>
          )}

          {showAccountReports && renderLink(ACCOUNT_REPORTS_ITEM)}

          {visibleSetting.length > 0 && (
            <div className="nav-group">
              <button
                type="button"
                className={`nav-item nav-group-btn ${openSetting ? 'is-open' : ''}`}
                aria-expanded={openSetting}
                title="Setting"
                onClick={() => {
                  if (collapsed) {
                    setCollapsed(false);
                    setOpenSetting(true);
                  } else {
                    setOpenSetting((v) => !v);
                  }
                }}
              >
                <span className="nav-icon"><MenuIcon name="gear" /></span>
                <span className="nav-label">Setting</span>
                <span className={`nav-group-chevron ${openSetting ? 'is-open' : ''}`} aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </button>
              {openSetting && (
                <div className="nav-group-items">
                  {visibleSetting.map(renderLink)}
                </div>
              )}
            </div>
          )}

          {totalVisible === 0 && <p className="nav-empty">No screens available for your role.</p>}
        </nav>
        <div className="sidebar-user" title={`${user?.userid || ''} (${user?.role || ''})`}>
          <div className="sidebar-avatar" aria-hidden="true">
            {(user?.userid || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="sidebar-user-meta">
            <div className="sidebar-user-name">{user?.userid}</div>
            <div className="sidebar-user-role">{user?.role}</div>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="topbar-icon-btn topbar-mobile-toggle"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle menu"
            title="Open menu"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <div className="topbar-brand">
            <span className="topbar-title" title={labName}>{labName}</span>
          </div>

          <div className="topbar-right">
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
                    ? 'Internet offline — running on Local LabPro Agent'
                    : 'Internet offline — no Local Agent detected'
              }
            >
              <span className="conn-dot" aria-hidden="true" />
              {connMode === 'online' ? 'Online' : connMode === 'offline-agent' ? 'Offline (Agent)' : 'Offline'}
            </span>

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
              ) : (
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => setShowQuickSearch(true)}
              aria-label="Quick Search"
              title="Quick Search (Ctrl+K)"
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>

            <button
              type="button"
              className="topbar-icon-btn topbar-logout-btn"
              onClick={logout}
              aria-label="Logout"
              title="Logout"
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </header>
        <main className="content">
          <ErrorBanner />
          {children}
        </main>
      </div>

      {showQuickSearch && <QuickSearchModal onClose={() => setShowQuickSearch(false)} />}
    </div>
  );
}
