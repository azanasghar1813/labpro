// Signature (§3.14): up to 8 doctor cards (Doctor 1–8) — Doctor Name,
// Qualifications, Role, Signature Image (real upload, PNG/JPG max
// 2 MB), Active toggle, Position In Report (Left/Center/Right), Save
// Signature button per card. Saved signatures appear on reports.
import { useEffect, useState } from 'react';
import { ApiError, api, uploadFile } from '../api';
import { PageMessages } from './admin-common';

interface Signature {
  slotNumber: number; doctorName?: string | null; qualifications?: string | null;
  role?: string | null; isActive: boolean; positionInReport: string;
  signatureImageUrl?: string | null;
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000';
function imgSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith('http') ? url : `${API_BASE}${url}`;
}

export default function SignaturePage() {
  const [cards, setCards] = useState<Signature[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [busySlot, setBusySlot] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api.get<{ signatures: Signature[] }>('/signatures');
      setCards(d.signatures);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load signatures.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  function patch(slot: number, patch: Partial<Signature>) {
    setCards(cards.map((c) => (c.slotNumber === slot ? { ...c, ...patch } : c)));
  }

  async function saveCard(card: Signature) {
    setBusySlot(card.slotNumber); setError('');
    try {
      const d = await api.put<{ message: string; signature: Signature }>(`/signatures/${card.slotNumber}`, {
        doctorName: card.doctorName || undefined,
        qualifications: card.qualifications || undefined,
        role: card.role || undefined,
        isActive: card.isActive,
        positionInReport: card.positionInReport,
      });
      setToast(d.message);
      patch(card.slotNumber, d.signature);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the signature.');
    } finally { setBusySlot(null); }
  }

  async function uploadImage(card: Signature, file: File | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      setError('Only PNG and JPG images are allowed.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Signature image must be 2 MB or smaller.');
      return;
    }
    setBusySlot(card.slotNumber); setError('');
    try {
      const form = new FormData();
      form.append('signature', file);
      const d = await uploadFile<{ message: string; signatureImageUrl: string }>(`/signatures/${card.slotNumber}/upload`, form);
      setToast(d.message);
      patch(card.slotNumber, { signatureImageUrl: d.signatureImageUrl });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not upload the signature image.');
    } finally { setBusySlot(null); }
  }

  return (
    <div>
      <h2>Signature</h2>
      <p className="muted">Signature settings for doctors — these signatures will appear on lab reports</p>
      <PageMessages toast={toast} error={error} />
      {loading ? <p>Loading signatures…</p> : (
        <div className="sig-grid">
          {cards.map((card) => (
            <div key={card.slotNumber} className="card sig-card">
              <h3>Doctor {card.slotNumber}</h3>
              <label>Doctor Name
                <input value={card.doctorName || ''} onChange={(e) => patch(card.slotNumber, { doctorName: e.target.value })} placeholder="Doctor Name" />
              </label>
              <label>Qualifications
                <input value={card.qualifications || ''} onChange={(e) => patch(card.slotNumber, { qualifications: e.target.value })} placeholder="Qualifications" />
              </label>
              <label>Role
                <input value={card.role || ''} onChange={(e) => patch(card.slotNumber, { role: e.target.value })} placeholder="Role" />
              </label>
              <label>Signature Image
                <input
                  type="file" accept="image/png,image/jpeg"
                  onChange={(e) => void uploadImage(card, e.target.files?.[0])}
                />
                <span className="muted small">PNG/JPG, max 2 MB</span>
              </label>
              {imgSrc(card.signatureImageUrl) && (
                <img src={imgSrc(card.signatureImageUrl) ?? ''} alt={`Signature of Doctor ${card.slotNumber}`} className="sig-preview" />
              )}
              <label className="checkbox-row">
                <input type="checkbox" checked={card.isActive} onChange={(e) => patch(card.slotNumber, { isActive: e.target.checked })} />
                Active
              </label>
              <label>Position In Report
                <select value={card.positionInReport} onChange={(e) => patch(card.slotNumber, { positionInReport: e.target.value })}>
                  <option value="Left">Left</option>
                  <option value="Center">Center</option>
                  <option value="Right">Right</option>
                </select>
              </label>
              <button type="button" className="btn-primary" disabled={busySlot === card.slotNumber} onClick={() => void saveCard(card)}>
                Save Signature
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
