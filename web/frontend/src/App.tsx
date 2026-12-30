import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { useAuth } from './auth';
const Booking = lazy(() => import('./pages/Booking'));
const ChangePassword = lazy(() => import('./pages/ChangePassword'));
const CollectionPoints = lazy(() => import('./pages/CollectionPoints'));
const Critical = lazy(() => import('./pages/Critical'));
const Formulas = lazy(() => import('./pages/Formulas'));
const LabSetting = lazy(() => import('./pages/LabSetting'));
const Operators = lazy(() => import('./pages/Operators'));
const OutsourceLabs = lazy(() => import('./pages/OutsourceLabs'));
const PanelAuthorization = lazy(() => import('./pages/PanelAuthorization'));
const Panels = lazy(() => import('./pages/Panels'));
const SignaturePage = lazy(() => import('./pages/SignaturePage'));
const TestPackages = lazy(() => import('./pages/TestPackages'));
const TestPrices = lazy(() => import('./pages/TestPrices'));
const TestSequence = lazy(() => import('./pages/TestSequence'));
const TestSetting = lazy(() => import('./pages/TestSetting'));
import Dashboard from './pages/Dashboard';
import Forbidden from './pages/Forbidden';
import Login from './pages/Login';
const PatientReport = lazy(() => import('./pages/PatientReport'));
const Reports = lazy(() => import('./pages/Reports'));
const Results = lazy(() => import('./pages/Results'));
const Search = lazy(() => import('./pages/Search'));
const Verify = lazy(() => import('./pages/Verify'));
const WorkList = lazy(() => import('./pages/WorkList'));
// Phase 5 pages.
const AccountReports = lazy(() => import('./pages/AccountReports'));
const Backup = lazy(() => import('./pages/Backup'));
const ComponentsGallery = lazy(() => import('./pages/ComponentsGallery'));
const Consultants = lazy(() => import('./pages/Consultants'));
const DeleteLabData = lazy(() => import('./pages/DeleteLabData'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Inventory = lazy(() => import('./pages/Inventory'));
const LIS = lazy(() => import('./pages/LIS'));
const NotificationSettings = lazy(() => import('./pages/NotificationSettings'));
const Phlebotomy = lazy(() => import('./pages/Phlebotomy'));
const Subscription = lazy(() => import('./pages/Subscription'));
import type { ReactNode } from 'react';

function OnlineReportRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page">Loading…</div>;
  return user ? <Layout><PatientReport /></Layout> : <PatientReport />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-page">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

// Permission gate: a user without the named permission is sent to
// /forbidden with a clear message — the sidebar also hides the screen.
function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { hasPermission } = useAuth();
  if (!hasPermission(permission)) return <Navigate to="/forbidden" replace />;
  return <>{children}</>;
}

function Gated({ permission, children }: { permission: string; children: ReactNode }) {
  return (
    <RequireAuth>
      <Layout>
        <RequirePermission permission={permission}>{children}</RequirePermission>
      </Layout>
    </RequireAuth>
  );
}

export default function App() {
  return (
    <Suspense fallback={<div className="center-page" role="status">Loading...</div>}><Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/forbidden" element={<Forbidden />} />
      <Route path="/home" element={<Gated permission="Dashboard"><Dashboard /></Gated>} />
      <Route path="/reception/patient-booking" element={<Gated permission="Reception"><Booking /></Gated>} />
      <Route path="/search" element={<Gated permission="Search"><Search /></Gated>} />
      <Route path="/results" element={<Gated permission="Result Entry"><Results /></Gated>} />
      <Route path="/verify" element={<Gated permission="Verification"><Verify /></Gated>} />
      <Route path="/worklist" element={<Gated permission="WorkList"><WorkList /></Gated>} />
      <Route path="/critical" element={<Gated permission="Critical"><Critical /></Gated>} />
      <Route path="/reports" element={<Gated permission="Reports"><Reports /></Gated>} />
      <Route path="/phlebotomy" element={<Gated permission="Phlebotomy"><Phlebotomy /></Gated>} />
      <Route path="/consultants" element={<Gated permission="Consultant"><Consultants /></Gated>} />
      <Route path="/lis" element={<Gated permission="Result Entry"><LIS /></Gated>} />
      <Route path="/expenses" element={<Gated permission="Expenses"><Expenses /></Gated>} />
      <Route path="/inventory" element={<Gated permission="Inventory"><Inventory /></Gated>} />
      <Route path="/account-reports" element={<Gated permission="Account Reports"><AccountReports /></Gated>} />
      <Route path="/support" element={<Navigate to="/home" replace />} />
      <Route path="/notification-settings" element={<Gated permission="Setting"><NotificationSettings /></Gated>} />
      <Route path="/backup" element={<Gated permission="Admin Panel"><Backup /></Gated>} />
      <Route path="/delete-lab-data" element={<Gated permission="Admin Panel"><DeleteLabData /></Gated>} />
      <Route path="/subscription-expired" element={<Gated permission="Dashboard"><Subscription /></Gated>} />
      {/* Dev-only component gallery (§3.29): reachable by direct URL only,
          never in the sidebar, clearly labelled as dummy data. */}
      <Route path="/components" element={<Gated permission="Dashboard"><ComponentsGallery /></Gated>} />
      {/* Appendix A redirect routes — resolved to real screens in Phase 5:
          /copy-templates -> Lab Setting (slip/report templates live there);
          /labs -> Lab Setting (the lab's own settings);
          /tickets and /support-portal -> Support (the ticket list lives there);
          /patient and /reference -> Dashboard (the original's own behaviour,
          kept: /reference is now /consultants for the References screen);
          /subscription-expired -> the real Subscription screen above.
          /under-development no longer exists: nothing redirects to a
          "Coming Soon" page anywhere in the app. */}
      <Route path="/copy-templates" element={<Navigate to="/lab-setting" replace />} />
      <Route path="/labs" element={<Navigate to="/lab-setting" replace />} />
      <Route path="/tickets" element={<Navigate to="/home" replace />} />
      <Route path="/support-portal" element={<Navigate to="/home" replace />} />
      <Route path="/patient" element={<Navigate to="/home" replace />} />
      <Route path="/reference" element={<Navigate to="/consultants" replace />} />
      <Route path="/under-development" element={<Navigate to="/home" replace />} />
      <Route path="/operators" element={<Gated permission="Operator"><Operators /></Gated>} />
      <Route path="/collection-points" element={<Gated permission="Collection Point"><CollectionPoints /></Gated>} />
      <Route path="/panels" element={<Gated permission="Panel"><Panels /></Gated>} />
      <Route path="/panel-authorization" element={<Gated permission="Panel"><PanelAuthorization /></Gated>} />
      <Route path="/test-prices" element={<Gated permission="Test Setting"><TestPrices /></Gated>} />
      <Route path="/test-setting" element={<Gated permission="Test Setting"><TestSetting /></Gated>} />
      <Route path="/test-packages" element={<Gated permission="Test Setting"><TestPackages /></Gated>} />
      <Route path="/test-sequence" element={<Gated permission="Test Setting"><TestSequence /></Gated>} />
      <Route path="/formulas" element={<Gated permission="Test Setting"><Formulas /></Gated>} />
      <Route path="/outsource-labs" element={<Gated permission="Test Setting"><OutsourceLabs /></Gated>} />
      <Route path="/signature" element={<Gated permission="Signature"><SignaturePage /></Gated>} />
      <Route path="/lab-setting" element={<Gated permission="Lab Setting"><LabSetting /></Gated>} />
      <Route path="/password" element={<Gated permission="Password"><ChangePassword /></Gated>} />
      <Route path="/online-report" element={<OnlineReportRoute />} />
      <Route path="/" element={<Navigate to="/home" replace />} />
      {/* No catch-all to a placeholder page: unknown routes go home. */}
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes></Suspense>
  );
}
