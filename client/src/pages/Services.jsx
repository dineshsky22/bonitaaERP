import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { money } from '../format.js';
import { Empty, ErrorNote, Field, Modal, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

function ServiceForm({ svc, onClose, onSaved }) {
  const [form, setForm] = useState(svc || { name: '', category: '', price: '', duration_min: 30, sac: '999722', gst_rate: 18 });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const body = { name: form.name, category: form.category, price: Number(form.price), duration_min: Number(form.duration_min) || 30, sac: form.sac, gst_rate: Number(form.gst_rate), price_note: form.price_note || null };
      onSaved(svc ? await api.put(`/services/${svc.id}`, body) : await api.post('/services', body));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={svc ? 'Edit service' : 'New service'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name *" full><input {...bind('name')} required autoFocus /></Field>
        <Field label="Category"><input {...bind('category')} placeholder="Consultation, Skin, Hair…" /></Field>
        <Field label="Duration (min)"><input type="number" min="5" step="5" {...bind('duration_min')} /></Field>
        <Field label="Price (₹) *"><input type="number" min="0" step="0.01" {...bind('price')} required /></Field>
        <Field label="Price note" hint="e.g. Per session, ₹3,000 to ₹9,000 depending on area" full><input {...bind('price_note')} maxLength={80} /></Field>
        <Field label="SAC code" hint="GST service code"><input {...bind('sac')} /></Field>
        <Field label="GST rate"><Select {...bind('gst_rate')}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Services() {
  const { can } = useAuth();
  const admin = can();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(() => api.get(`/services${admin ? '?all=1' : ''}`).then(setRows).catch((e) => setError(e.message)), [admin]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (s) => {
    try { await api.put(`/services/${s.id}`, { active: !s.active }); load(); } catch (e) { setError(e.message); }
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted">Treatments and consultations offered at the clinic, with their standard prices.</p>
        {admin && <button className="btn btn-primary" onClick={() => setModal({})}><Icon name="plus" size={18} /> New service</button>}
      </div>
      <ErrorNote error={error} />
      <div className="card flush">
        {!rows ? <div className="pad muted">Loading…</div> : rows.length === 0 ? <Empty>No services yet.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Service</th><th>Category</th><th className="right">Duration</th><th className="right">Price</th><th className="right">GST</th>{admin && <th>Status</th>}{admin && <th className="right">Actions</th>}</tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className={s.active ? '' : 'dim'}>
                    <td className="strong">{s.name}</td>
                    <td>{s.category || '—'}</td>
                    <td className="right">{s.duration_min} min</td>
                    <td className="right">{money(s.price)}{s.price_note && <div className="muted small">{s.price_note}</div>}</td>
                    <td className="right">{s.gst_rate ?? 0}% <span className="muted small mono">{s.sac}</span></td>
                    {admin && <td>{s.active ? 'Active' : 'Hidden'}</td>}
                    {admin && (
                      <td className="right"><div className="actions">
                        <button className="btn btn-sm" onClick={() => setModal({ svc: s })}>Edit</button>
                        <button className="btn btn-sm" onClick={() => toggle(s)}>{s.active ? 'Hide' : 'Show'}</button>
                      </div></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modal && <ServiceForm svc={modal.svc} onClose={() => setModal(null)} onSaved={load} />}
    </div>
  );
}
