import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';

// Online-report view for Patient logins. It shows the patient's own identity
// and their own cases only, fetched live from the API. In Phase 0 there are
// no cases yet, so the list is honestly empty; report downloads arrive in
// Phase 2, when a case becomes READY.
interface PatientCase {
  case_id: string;
  status: string;
  total: number;
  net: number;
  paid: number;
  balance: number;
  created_at: string;
}

export default function PatientReport() {
  const { user } = useAuth();
  const [cases, setCases] = useState<PatientCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ cases: PatientCase[] }>('/patient/cases')
      .then((d) => { if (!cancelled) setCases(d.cases); })
      .catch(() => { if (!cancelled) setError('Could not load your reports.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="center-page">
      <h1>Online Report</h1>
      <p>
        Signed in as <strong>{user?.fullName}</strong> (Patient Number {user?.userid}, MRN {user?.mrn})
      </p>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading your reports…</p>
      ) : cases.length === 0 ? (
        <p>No reports available yet. Your reports will appear here once a case is ready.</p>
      ) : (
        <table className="table">
          <thead>
            <tr><th>Case ID</th><th>Date</th><th>Status</th><th>Total</th><th>Paid</th><th>Balance</th></tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.case_id}>
                <td>{c.case_id}</td>
                <td>{new Date(c.created_at).toLocaleString()}</td>
                <td>{c.status}</td>
                <td>{c.total}</td>
                <td>{c.paid}</td>
                <td>{c.balance}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
