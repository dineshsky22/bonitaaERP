import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDate, fmtTime, todayStr } from '../format.js';
import { Badge, Empty, ErrorNote, Modal, Field, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import AppointmentForm from './AppointmentForm.jsx';
import Select from '../components/Select.jsx';

function shiftDate(d, days) {
  const dt = new Date(d + 'T00:00:00');
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function ConsultForm({ appt, onClose, onSaved }) {
  const [form, setForm] = useState({ diagnosis: appt.diagnosis ?? '', prescription: appt.prescription ?? '', notes: appt.notes ?? '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const bind = bindTo(form, setForm);

  const save = async (complete) => {
    setBusy(true);
    setError('');
    try {
      const saved = await api.put(`/appointments/${appt.id}`, { ...form, ...(complete ? { status: 'completed' } : {}) });
      onSaved(saved);
      onClose();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Consultation: ${appt.patient_name}`} onClose={onClose} wide>
      <div className="muted small" style={{ marginBottom: 12 }}>
        {fmtDate(appt.date)} · {fmtTime(appt.time)} · {appt.service_name || 'General visit'}{appt.reason ? ` · ${appt.reason}` : ''}
        {' · '}<Link to={`/patients/${appt.patient_id}`} className="link">View history</Link>
      </div>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); save(true); }}>
        <Field label="Diagnosis" full><textarea rows={2} {...bind('diagnosis')} autoFocus /></Field>
        <Field label="Prescription / treatment plan" full><textarea rows={4} {...bind('prescription')} placeholder="Medicine, dosage, duration…" /></Field>
        <Field label="Notes" full><textarea rows={2} {...bind('notes')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={() => save(false)} disabled={busy}>Save draft</button>
          <button className="btn btn-primary" disabled={busy}>Save &amp; mark completed</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Appointments() {
  const { user, can } = useAuth();
  const [date, setDate] = useState(todayStr());
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState('');
  const [doctors, setDoctors] = useState([]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // {type:'new'|'edit'|'consult', appt}
  const [params, setParams] = useSearchParams();
  // Opened from a free slot on the doctor schedule: /appointments?new=1&doctor=..&date=..&time=..
  useEffect(() => {
    if (params.get('new')) {
      if (params.get('date')) setDate(params.get('date'));
      setModal({ type: 'new', prefill: { doctor_id: params.get('doctor') || '', date: params.get('date') || todayStr(), time: params.get('time') || '10:00' } });
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const load = useCallback(() => {
    api.get(`/appointments${qs({ date, doctor_id: doctorId, status })}`).then(setRows).catch((e) => setError(e.message));
  }, [date, doctorId, status]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (user.role !== 'doctor') api.get('/users/doctors').then(setDoctors); }, [user.role]);

  const setApptStatus = async (a, s) => {
    setError('');
    try { await api.put(`/appointments/${a.id}`, { status: s }); load(); } catch (e) { setError(e.message); }
  };

  const isToday = date === todayStr();

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="row-gap wrap">
          <div className="date-nav">
            <button className="btn" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day">‹</button>
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button className="btn" onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day">›</button>
            {!isToday && <button className="btn" onClick={() => setDate(todayStr())}>Today</button>}
          </div>
          {user.role !== 'doctor' && (
            <Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">All doctors</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="checked_in">Checked in</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No show</option>
          </Select>
        </div>
        {can('receptionist') && (
          <button className="btn btn-primary" onClick={() => setModal({ type: 'new' })}><Icon name="plus" size={18} /> Book appointment</button>
        )}
      </div>
      <ErrorNote error={error} />

      <div className="card flush">
        <div className="pad card-head"><h3>{isToday ? 'Today' : fmtDate(date)}</h3><span className="muted small">{rows?.length ?? 0} appointments</span></div>
        {!rows ? <div className="pad muted">Loading…</div> : rows.length === 0 ? <Empty>No appointments for this day.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Time</th><th>Patient</th><th>Service</th>{user.role !== 'doctor' && <th>Doctor</th>}<th>Status</th><th className="right">Actions</th></tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const open = a.status === 'scheduled' || a.status === 'checked_in';
                  return (
                    <tr key={a.id}>
                      <td className="strong nowrap">{fmtTime(a.time)}</td>
                      <td><Link to={`/patients/${a.patient_id}`} className="strong">{a.patient_name}</Link>
                        <div className="muted small">{a.patient_code} · {a.patient_phone}</div></td>
                      <td>{a.service_name || 'General visit'}{a.reason && <div className="muted small">{a.reason}</div>}</td>
                      {user.role !== 'doctor' && <td>{a.doctor_name}</td>}
                      <td><Badge status={a.status} /></td>
                      <td className="right">
                        <div className="actions">
                          {can('receptionist') && a.status === 'scheduled' && <button className="btn btn-sm" onClick={() => setApptStatus(a, 'checked_in')}>Check in</button>}
                          {can('doctor') && a.status !== 'cancelled' && a.status !== 'no_show' &&
                            <button className="btn btn-sm btn-primary" onClick={() => setModal({ type: 'consult', appt: a })}>{a.status === 'completed' ? 'Notes' : 'Consult'}</button>}
                          {can('receptionist', 'pharmacist') && a.status === 'completed' && (
                            a.invoice_id
                              ? <Link className="btn btn-sm" to={`/billing/${a.invoice_id}`}>View bill</Link>
                              : <Link className="btn btn-sm" to={`/billing/new?appointment=${a.id}`}>Create bill</Link>
                          )}
                          {can('receptionist') && open && <button className="btn btn-sm" onClick={() => setModal({ type: 'edit', appt: a })}>Edit</button>}
                          {can('receptionist') && open && <button className="btn btn-sm btn-danger-text" onClick={() => confirm('Cancel this appointment?') && setApptStatus(a, 'cancelled')}>Cancel</button>}
                          {can('receptionist') && a.status === 'scheduled' && date < todayStr() && <button className="btn btn-sm" onClick={() => setApptStatus(a, 'no_show')}>No show</button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal?.type === 'new' && <AppointmentForm defaultDate={modal.prefill?.date || date} defaultDoctor={modal.prefill?.doctor_id} defaultTime={modal.prefill?.time} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'edit' && <AppointmentForm appointment={modal.appt} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'consult' && <ConsultForm appt={modal.appt} onClose={() => setModal(null)} onSaved={load} />}
    </div>
  );
}
