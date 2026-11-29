import { Link } from 'react-router-dom';

// Shown when the API returns 403, or when a user opens a screen their
// permission matrix does not allow. The message names the missing access.
export default function Forbidden() {
  return (
    <div className="center-page">
      <h1>Forbidden</h1>
      <p>You do not have permission to open this screen.</p>
      <p className="muted">Ask your lab administrator to grant you the required permission.</p>
      <Link className="btn-primary" to="/home">Back to Dashboard</Link>
    </div>
  );
}
