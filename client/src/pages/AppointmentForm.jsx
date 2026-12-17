import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { todayStr } from '../format.js';
import { Modal, Field, ErrorNote, bindTo } from '../components/ui.jsx';
import Select from '../components/Select.jsx';

export default function AppointmentForm({ patient, appointment, defaultDate, defaultDoctor, defaultTime, onClose, onSaved }) {
  const [form, setForm] = useState(() => appointment
    ? { patient_id: appointment.patient_id, doctor_id: appointment.doctor_id, service_id: appointment.service_id ?? '', date: appointment.date, time: appointment.time, reason: appointment.reason ?? '' }
    : { patient_id: patient?.id ?? '', doctor_id: defaultDoctor ? Number(defaultDoctor) : '', service_id: '', date: defaultDate || todayStr(), time: defaultTime || '10:00', reason: '' });
  const [patients, setPatients] = useState(patient ? [patient] : []);
  const [doctors, setDoctors] = useState([]);
  const [services, setServices] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const bind = bindTo(form, setForm);

  useEffect(() => {
    if (!patient) api.get('/patients').then(setPatients).catch((e) => setError(e.message));
    api.get('/users/doctors').then((d) => {
      setDoctors(d);
      if (d.length === 1) setForm((f) => ({ ...f, doctor_id: f.doctor_id || d[0].id }));
    });
    api.get('/services').then(setServices);
  }, [patient]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { ...form, service_id: form.service_id || null };
      const saved = appointment ? await api.put(`/appointments/${appointment.id}`, body) : await api.post('/appointments', body);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={appointment ? 'Edit appointment' : 'Book appointment'} onClose={onClose}>
      <form onSubmit={submit} className="form-grid">
        <Field label="Patient *" full>
          <Select {...bind('patient_id')} required disabled={!!patient}>
            <option value="">Select patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.phone} ({p.code})</option>)}
          </Select>
        </Field>
        <Field label="Doctor *">
          <Select {...bind('doctor_id')} required>
            <option value="">Select doctor</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialization ? ` (${d.specialization})` : ''}</option>)}
          </Select>
        </Field>
        <Field label="Service">
          <Select {...bind('service_id')}>
            <option value="">General visit</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Date *"><input type="date" {...bind('date')} required /></Field>
        <Field label="Time *"><input type="time" {...bind('time')} required step={300} /></Field>
        <Field label="Reason for visit" full><input {...bind('reason')} placeholder="e.g. Hair fall, follow-up" /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : appointment ? 'Save changes' : 'Book'}</button>
        </div>
      </form>
    </Modal>
  );
}
