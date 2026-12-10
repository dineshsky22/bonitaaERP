import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { age, fmtDate, fmtTime, money } from '../format.js';
import { Badge, Empty, ErrorNote } from '../components/ui.jsx';
import PatientForm from './PatientForm.jsx';
import AppointmentForm from './AppointmentForm.jsx';

export default function PatientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [booking, setBooking] = useState(false);

  const load = useCallback(() => api.get(`/patients/${id}`).then(setP).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  const remove = async () => {
    if (!confirm(`Delete patient ${p.name}? This also removes their appointments.`)) return;
    try {
      await api.del(`/patients/${id}`);
      navigate('/patients');
    } catch (e) { setError(e.message); }
  };

  if (error && !p) return <ErrorNote error={error} />;
  if (!p) return <div className="muted">Loading…</div>;

  const info = [
    ['Patient ID', p.code], ['Phone', p.phone], ['Email', p.email], ['Gender', p.gender],
    ['Date of birth', p.dob ? `${fmtDate(p.dob)} (${age(p.dob)} yrs)` : null], ['Blood group', p.blood_group],
    ['Address', p.address], ['Registered', fmtDate(p.created_at)],
  ];
  const billed = p.invoices.filter((i) => i.status !== 'cancelled');
  const due = billed.reduce((s, i) => s + (i.total - i.paid), 0);

  return (
    <div className="stack">
      <div className="toolbar">
        <div>
          <Link to="/patients" className="link small">← All patients</Link>
          <h2 className="page-title">{p.name}</h2>
        </div>
        <div className="row-gap">
          {can('receptionist') && <button className="btn" onClick={() => setBooking(true)}>Book appointment</button>}
          {can('receptionist', 'pharmacist') && <Link className="btn" to={`/billing/new?patient=${p.id}`}>New invoice</Link>}
          {can('receptionist', 'doctor') && <button className="btn btn-primary" onClick={() => setEditing(true)}>Edit</button>}
        </div>
      </div>
      <ErrorNote error={error} />

      {p.allergies && <div className="alert-warn"><strong>Allergies:</strong> {p.allergies}</div>}

      <div className="grid-2">
        <section className="card">
          <h3>Details</h3>
          <dl className="details">
            {info.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
          </dl>
          {p.notes && <p className="note">{p.notes}</p>}
          {can() && <button className="btn btn-danger-text" onClick={remove}>Delete patient</button>}
        </section>

        <section className="card">
          <h3>Billing summary</h3>
          <dl className="details">
            <div><dt>Visits completed</dt><dd>{p.appointments.filter((a) => a.status === 'completed').length}</dd></div>
            <div><dt>Total billed</dt><dd>{money(billed.reduce((s, i) => s + i.total, 0))}</dd></div>
            <div><dt>Balance due</dt><dd className={due > 0 ? 'warn-text strong' : ''}>{money(due)}</dd></div>
          </dl>
          {can('receptionist', 'pharmacist') && p.invoices.length > 0 && (
            <ul className="list compact">
              {p.invoices.map((i) => (
                <li key={i.id} className="list-row">
                  <Link to={`/billing/${i.id}`} className="mono">{i.number}</Link>
                  <span className="muted small grow">{fmtDate(i.date)}</span>
                  <span>{money(i.total)}</span>
                  <Badge status={i.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <h3>Visit history</h3>
        {p.appointments.length === 0 ? <Empty>No visits yet.</Empty> : (
          <div className="timeline">
            {p.appointments.map((a) => (
              <div key={a.id} className="timeline-item">
                <div className="timeline-date">
                  <div className="strong">{fmtDate(a.date)}</div>
                  <div className="muted small">{fmtTime(a.time)}</div>
                </div>
                <div className="grow">
                  <div className="row-gap">
                    <span className="strong">{a.service_name || 'Consultation'}</span>
                    <Badge status={a.status} />
                  </div>
                  <div className="muted small">{a.doctor_name}{a.reason ? ` · ${a.reason}` : ''}</div>
                  {a.diagnosis && <div className="small"><b>Diagnosis:</b> {a.diagnosis}</div>}
                  {a.prescription && <div className="small"><b>Prescription:</b> {a.prescription}</div>}
                  {a.notes && <div className="small muted">{a.notes}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && <PatientForm patient={p} onClose={() => setEditing(false)} onSaved={load} />}
      {booking && <AppointmentForm patient={p} onClose={() => setBooking(false)} onSaved={load} />}
    </div>
  );
}
