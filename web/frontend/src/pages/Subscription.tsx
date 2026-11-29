// Subscription (Appendix A: /subscription-expired redirected to /home in
// the original because the demo subscription was active). This is a REAL
// screen: the current subscription status for this lab. This build has no
// subscription expiry configured (self-hosted, no vendor subscription),
// so the status is Active with no expiry date — stated plainly.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { PageMessages } from './admin-common';

interface SubInfo { labName: string; status: string; expiresAt: string | null; message: string; installedSince: string | null }

export default function Subscription() {
  const [info, setInfo] = useState<SubInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<SubInfo>('/subscription')
      .then(setInfo)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load subscription status.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h2>Subscription</h2>
      <PageMessages toast="" error={error} />
      {loading ? <p>Loading subscription status…</p> : info && (
        <div className="card form-section">
          <dl className="saved-grid">
            <dt>Lab</dt><dd>{info.labName}</dd>
            <dt>Status</dt><dd><strong>{info.status}</strong></dd>
            <dt>Expires</dt><dd>{info.expiresAt ? new Date(info.expiresAt).toLocaleDateString() : 'No expiry configured'}</dd>
            <dt>Installed</dt><dd>{info.installedSince ? new Date(info.installedSince).toLocaleDateString() : '—'}</dd>
          </dl>
          <p className="muted">{info.message}</p>
        </div>
      )}
    </div>
  );
}
