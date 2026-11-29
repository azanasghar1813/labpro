// Component Gallery — DEV ONLY (§3.29). The original shipped a component
// showcase with dummy data reachable in production. In this rebuild it is
// NOT in the sidebar: it is reachable only by direct URL (/components),
// clearly labelled as a developer gallery, and every example is labelled
// dummy data so it can never be mistaken for real lab data.
export default function ComponentsGallery() {
  return (
    <div>
      <h2>Component Gallery — Developer Only</h2>
      <p className="error" role="note">
        This page is a developer component gallery, not a lab screen. All data below is dummy data for
        UI testing only — it is not connected to any patient, case or billing record.
      </p>
      <div className="card form-section">
        <h3>Buttons (dummy)</h3>
        <div className="form-actions">
          <button type="button" className="btn-primary">Filled Button</button>
          <button type="button" className="btn-outline">Outline Button</button>
          <button type="button" className="btn-outline" disabled>Loading…</button>
        </div>
      </div>
      <div className="card form-section">
        <h3>Inputs (dummy)</h3>
        <div className="form-grid">
          <label>Text Input<input defaultValue="Aamir Shah" /></label>
          <label>Number Input<input type="number" defaultValue={1250} /></label>
          <label>Select
            <select defaultValue="June"><option>June</option><option>July</option></select>
          </label>
        </div>
      </div>
      <div className="card form-section">
        <h3>Data Table (dummy data — Fatima Khan, June 2026, PKR amounts are examples only)</h3>
        <table className="table">
          <thead><tr><th>Name</th><th>Date</th><th>Amount (PKR)</th></tr></thead>
          <tbody>
            <tr><td>Fatima Khan</td><td>June 2026</td><td>1,250.00</td></tr>
            <tr><td>Aamir Shah</td><td>June 2026</td><td>900.00</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
