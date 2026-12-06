import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { useAuth } from './auth';
import Booking from './pages/Booking';
import ChangePassword from './pages/ChangePassword';
import CollectionPoints from './pages/CollectionPoints';
import Critical from './pages/Critical';
import Formulas from './pages/Formulas';
import LabSetting from './pages/LabSetting';
import Operators from './pages/Operators';
import OutsourceLabs from './pages/OutsourceLabs';
import PanelAuthorization from './pages/PanelAuthorization';
import Panels from './pages/Panels';
import SignaturePage from './pages/SignaturePage';
import TestPackages from './pages/TestPackages';
import TestPrices from './pages/TestPrices';
import TestSequence from './pages/TestSequence';
import TestSetting from './pages/TestSetting';
import Dashboard from './pages/Dashboard';
import Forbidden from './pages/Forbidden';
import Login from './pages/Login';
import PatientReport from './pages/PatientReport';
import Reports from './pages/Reports';
import Results from './pages/Results';
import Search from './pages/Search';
import Verify from './pages/Verify';
import WorkList from './pages/WorkList';
// Phase 5 pages.
import AccountReports from './pages/AccountReports';
import Backup from './pages/Backup';
import ComponentsGallery from './pages/ComponentsGallery';
import Consultants from './pages/Consultants';
import DeleteLabData from './pages/DeleteLabData';
import Expenses from './pages/Expenses';
import Inventory from './pages/Inventory';
import LIS from './pages/LIS';
import NotificationSettings from './pages/NotificationSettings';
import Phlebotomy from './pages/Phlebotomy';
import Subscription from './pages/Subscription';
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
    <Routes>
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
    </Routes>
  );
}
