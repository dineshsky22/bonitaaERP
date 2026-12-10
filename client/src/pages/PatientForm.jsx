import { useState } from 'react';
import { api } from '../api.js';
import { Modal, Field, ErrorNote, bindTo } from '../components/ui.jsx';

const EMPTY = { name: '', gender: '', dob: '', phone: '', email: '', address: '', blood_group: '', allergies: '', notes: '' };

export default function PatientForm({ patient, onClose, onSaved }) {
  const [form, setForm] = useState(patient ? { ...EMPTY, ...patient } : EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const bind = bindTo(form, setForm);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, form[k]]));
      const saved = patient ? await api.put(`/patients/${patient.id}`, body) : await api.post('/patients', body);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={patient ? 'Edit patient' : 'New patient'} onClose={onClose} wide>
      <form onSubmit={submit} className="form-grid">
        <Field label="Full name *"><input {...bind('name')} required autoFocus /></Field>
        <Field label="Phone *"><input {...bind('phone')} required inputMode="tel" /></Field>
        <Field label="Gender">
          <select {...bind('gender')}><option value="">—</option><option>Female</option><option>Male</option><option>Other</option></select>
        </Field>
        <Field label="Date of birth"><input type="date" {...bind('dob')} /></Field>
        <Field label="Email"><input type="email" {...bind('email')} /></Field>
        <Field label="Blood group">
          <select {...bind('blood_group')}>
            <option value="">—</option>
            {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => <option key={b}>{b}</option>)}
          </select>
        </Field>
        <Field label="Address" full><input {...bind('address')} /></Field>
        <Field label="Allergies" full><input {...bind('allergies')} placeholder="e.g. Penicillin" /></Field>
        <Field label="Notes" full><textarea rows={3} {...bind('notes')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save patient'}</button>
        </div>
      </form>
    </Modal>
  );
}
