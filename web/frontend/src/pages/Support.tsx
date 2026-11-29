// Support (§3.26): tickets with a real lifecycle — create, list (filter by
// type/status), view with the reply thread, reply (PENDING -> IN_PROGRESS),
// change status (RESOLVED / CLOSED), delete. Closed tickets cannot be
// reopened or replied to.
import { useEffect, useState } from 'react';
import { ApiError, api } from '../api';
import { Modal, PageMessages } from './admin-common';

interface Reply { id: number; reply: string; createdAt: string; repliedBy: string | null }
interface Ticket {
  id: number; subject: string; ticketType: string | null; priority: 'Low' | 'Medium' | 'High';
  description: string | null; status: 'PENDING' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  reply: string | null; createdBy: string | null; createdAt: string; replies?: Reply[];
}

const STATUSES = ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

export default function Support() {
  const [rows, setRows] = useState<Ticket[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [fSubject, setFSubject] = useState('');
  const [fType, setFType] = useState('');
  const [fPriority, setFPriority] = useState<'Low' | 'Medium' | 'High'>('Low');
  const [fDescription, setFDescription] = useState('');

  const [viewing, setViewing] = useState<Ticket | null>(null);
  const [replyText, setReplyText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Ticket | null>(null);

  async function load() {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (typeFilter) q.set('type', typeFilter);
      if (statusFilter) q.set('status', statusFilter);
      const d = await api.get<{ tickets: Ticket[] }>(`/support?${q.toString()}`);
      setRows(d.tickets);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load tickets.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function openView(t: Ticket) {
    try {
      const d = await api.get<Ticket>(`/support/${t.id}`);
      setViewing(d); setReplyText(''); setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the ticket.');
    }
  }

  function openAdd() {
    setEditing(null); setFSubject(''); setFType(''); setFPriority('Low'); setFDescription('');
    setShowForm(true); setError(''); setToast('');
  }
  function openEdit(t: Ticket) {
    setEditing(t); setFSubject(t.subject); setFType(t.ticketType || ''); setFPriority(t.priority);
    setFDescription(t.description || ''); setShowForm(true); setError(''); setToast('');
  }

  async function save() {
    if (!fSubject.trim()) { setError('Ticket Subject is required.'); return; }
    setBusy(true); setError('');
    try {
      if (editing) {
        await api.put(`/support/${editing.id}`, {
          subject: fSubject.trim(), ticketType: fType.trim() || undefined,
          priority: fPriority, description: fDescription.trim() || undefined,
        });
        setToast('Ticket updated successfully.');
      } else {
        const d = await api.post<{ message: string }>(`/support`, {
          subject: fSubject.trim(), ticketType: fType.trim() || undefined,
          priority: fPriority, description: fDescription.trim() || undefined,
        });
        setToast(d.message || 'Ticket submitted successfully.');
      }
      setShowForm(false); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the ticket.');
    } finally { setBusy(false); }
  }

  async function sendReply() {
    if (!viewing) return;
    if (!replyText.trim()) { setError('Reply text is required.'); return; }
    setBusy(true); setError('');
    try {
      await api.post(`/support/${viewing.id}/reply`, { reply: replyText.trim() });
      setToast('Reply added.');
      setReplyText('');
      const d = await api.get<Ticket>(`/support/${viewing.id}`);
      setViewing(d); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the reply.');
    } finally { setBusy(false); }
  }

  async function changeStatus(status: string) {
    if (!viewing) return;
    setBusy(true); setError('');
    try {
      await api.put(`/support/${viewing.id}`, { status });
      setToast(`Ticket marked ${status}.`);
      const d = await api.get<Ticket>(`/support/${viewing.id}`);
      setViewing(d); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the ticket status.');
    } finally { setBusy(false); }
  }

  async function doDelete() {
    if (!confirmDelete) return;
    setBusy(true); setError('');
    try {
      await api.delete(`/support/${confirmDelete.id}`);
      setToast('Ticket deleted successfully.');
      setConfirmDelete(null); await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the ticket.');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Support</h2>
      <PageMessages toast={toast} error={error} />
      <div className="filter-actions">
        <button type="button" className="btn-primary" onClick={openAdd}>Add Ticket</button>
        <input value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} placeholder="Filter by ticket type" aria-label="Filter by ticket type" />
        <label>Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <button type="button" className="btn-outline" onClick={() => void load()}>Search</button>
      </div>
      {loading ? <p>Loading tickets…</p> : rows.length === 0 ? <p>No tickets found.</p> : (
        <table className="table">
          <thead><tr><th>Sr No</th><th>Ticket Subject</th><th>Ticket Type</th><th>Priority</th><th>Date</th><th>Ticket Status</th><th>Ticket Reply</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((t, i) => (
              <tr key={t.id}>
                <td>{i + 1}</td><td>{t.subject}</td><td>{t.ticketType || '—'}</td><td>{t.priority}</td>
                <td>{new Date(t.createdAt).toLocaleString()}</td><td>{t.status}</td>
                <td>{t.reply ? t.reply.slice(0, 60) + (t.reply.length > 60 ? '…' : '') : '—'}</td>
                <td>
                  <span className="action-buttons">
                    <button type="button" className="btn-outline" onClick={() => void openView(t)}>View</button>
                    <button type="button" className="btn-outline" onClick={() => openEdit(t)}>Edit</button>
                    <button type="button" className="btn-outline" onClick={() => setConfirmDelete(t)}>Delete</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showForm && (
        <Modal title={editing ? 'Edit Ticket' : 'Add Ticket'}>
          <label>Ticket Subject*
            <input value={fSubject} onChange={(e) => setFSubject(e.target.value)} placeholder="Ticket Subject" />
          </label>
          <label>Ticket Type
            <input value={fType} onChange={(e) => setFType(e.target.value)} placeholder="e.g. General, Billing, Technical" />
          </label>
          <label>Priority
            <select value={fPriority} onChange={(e) => setFPriority(e.target.value as 'Low' | 'Medium' | 'High')}>
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
            </select>
          </label>
          <label>Description
            <textarea value={fDescription} onChange={(e) => setFDescription(e.target.value)} placeholder="Describe the issue" rows={4} />
          </label>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </Modal>
      )}

      {viewing && (
        <Modal title={`Ticket — ${viewing.subject}`} wide>
          <dl className="saved-grid">
            <dt>Type</dt><dd>{viewing.ticketType || '—'}</dd>
            <dt>Priority</dt><dd>{viewing.priority}</dd>
            <dt>Status</dt><dd>{viewing.status}</dd>
            <dt>Created</dt><dd>{new Date(viewing.createdAt).toLocaleString()}</dd>
            <dt>Created By</dt><dd>{viewing.createdBy || '—'}</dd>
          </dl>
          <p>{viewing.description || 'No description.'}</p>
          <h3>Replies</h3>
          {(viewing.replies?.length || 0) === 0 ? <p>No replies yet.</p> : (
            <ul>
              {(viewing.replies || []).map((r) => (
                <li key={r.id}><strong>{r.repliedBy || 'Support'}</strong> — {new Date(r.createdAt).toLocaleString()}<br />{r.reply}</li>
              ))}
            </ul>
          )}
          {viewing.status !== 'CLOSED' && (
            <>
              <label>Reply
                <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a reply…" rows={3} />
              </label>
              <div className="form-actions">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => void sendReply()}>Send Reply</button>
                {viewing.status !== 'RESOLVED' && (
                  <button type="button" className="btn-outline" disabled={busy} onClick={() => void changeStatus('RESOLVED')}>Mark Resolved</button>
                )}
                <button type="button" className="btn-outline" disabled={busy} onClick={() => void changeStatus('CLOSED')}>Close Ticket</button>
              </div>
            </>
          )}
          {viewing.status === 'CLOSED' && <p className="muted">This ticket is closed. Create a new ticket for a follow-up.</p>}
          <div className="form-actions">
            <button type="button" className="btn-outline" onClick={() => setViewing(null)}>Close</button>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Delete Ticket">
          <p>Delete ticket “{confirmDelete.subject}”? Its replies are deleted with it. This cannot be undone.</p>
          <div className="form-actions">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void doDelete()}>Delete</button>
            <button type="button" className="btn-outline" onClick={() => setConfirmDelete(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
