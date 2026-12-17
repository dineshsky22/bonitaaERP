import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtDate, SOURCE_LABEL, todayStr } from '../format.js';
import { Badge, Empty, ErrorNote, Field, HBars, Loading, Stat, bindTo } from '../components/ui.jsx';
import LeadDrawer from './LeadDrawer.jsx';
import Select from '../components/Select.jsx';

const EMPTY = { name: '', phone: '', gender: '', interest: '', notes: '', register_patient: true, book: true, doctor_id: '', service_id: '' };

function QuickCapture({ onSaved }) {
  const doctors = useApi('/users/doctors');
  const services = useApi('/services');
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [match, setMatch] = useState(null);
  const bind = bindTo(form, setForm);

  const checkPhone = async () => {
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length < 10) return setMatch(null);
    try {
      const [leads, patients] = await Promise.all([api.get(`/leads?q=${digits.slice(-10)}`), api.get(`/patients?q=${digits.slice(-10)}`)]);
      setMatch({ lead: leads[0], patient: patients[0] });
    } catch { setMatch(null); }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.post('/leads/walk-in', { ...form, doctor_id: form.book ? form.doctor_id : null });
      setDone(res);
      setForm(EMPTY);
      setMatch(null);
      onSaved();
    } catch (err) { setError(err.message); }
  };

  return (
    <section className="card">
      <h3>Capture a walk-in</h3>
      <p className="muted small">Takes 30 seconds. Do it before the consultation so no walk-in leaves without a record.</p>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name *"><input {...bind('name')} required /></Field>
        <Field label="Phone *"><input {...bind('phone')} required inputMode="tel" onBlur={checkPhone} /></Field>
        {match && (match.lead || match.patient) && (
          <div className="field-full alert-warn small">
            {match.patient && <>Already a patient: <Link className="link" to={`/patients/${match.patient.id}`}>{match.patient.name} ({match.patient.code})</Link>. </>}
            {match.lead && <>Open lead: {match.lead.name} ({match.lead.status}).</>}
          </div>
        )}
        <Field label="Gender"><Select {...bind('gender')}><option value="">—</option><option>Female</option><option>Male</option><option>Other</option></Select></Field>
        <Field label="Concern / interest"><input {...bind('interest')} placeholder="Hair fall, acne scars…" /></Field>
        <label className="check field-full"><input type="checkbox" {...bind('register_patient')} checked={form.register_patient} /> Register as patient now</label>
        <label className="check field-full"><input type="checkbox" {...bind('book')} checked={form.book} disabled={!form.register_patient} /> Book consultation now and check in</label>
        {form.book && form.register_patient && (
          <>
            <Field label="Doctor *">
              <Select {...bind('doctor_id')} required>
                <option value="">Select</option>
                {doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.specialization})</option>)}
              </Select>
            </Field>
            <Field label="Service">
              <Select {...bind('service_id')}>
                <option value="">Consultation</option>
                {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          </>
        )}
        <Field label="Notes" full><input {...bind('notes')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button className="btn btn-primary">Save walk-in</button></div>
      </form>
      {done && (
        <div className="success-note small">
          ✓ Saved. Follow-up set for {fmtDate(done.lead.next_follow_up)}.
          {done.patientId && <> <Link className="link" to={`/patients/${done.patientId}`}>Open patient</Link></>}
          {done.appointmentId && <> · <Link className="link" to="/appointments">Checked in for consultation</Link></>}
        </div>
      )}
    </section>
  );
}

export default function WalkIns() {
  const stats = useApi('/leads/stats');
  const queue = useApi('/leads/follow-ups');
  const sops = useApi('/sops');
  const [open, setOpen] = useState(null);
  const t = todayStr();
  const reload = () => { stats.reload(); queue.reload(); };
  const walkSop = sops.data?.find((s) => s.code === 'SOP-SAL-001');
  const walk = stats.data?.bySource.find((s) => s.source === 'walk_in');
  const others = stats.data?.bySource.filter((s) => s.source !== 'walk_in');
  const otherRate = others && others.reduce((a, s) => a + s.total, 0)
    ? Math.round((others.reduce((a, s) => a + s.converted, 0) / others.reduce((a, s) => a + s.total, 0)) * 1000) / 10 : 0;

  return (
    <div className="stack">
      {stats.data && (
        <div className="stats-grid">
          <Stat label="Walk-ins today" value={stats.data.walkInsToday} />
          <Stat label="Walk-in conversion" value={`${walk?.rate ?? 0}%`} sub={`vs ${otherRate}% for all other sources`} tone="good" />
          <Stat label="Follow-ups due now" value={stats.data.dueToday} tone={stats.data.dueToday ? 'warn' : undefined} />
          <Stat label="Converted (all time)" value={stats.data.byStatus.converted} sub={`${stats.data.byStatus.lost} lost`} to="/leads" />
        </div>
      )}
      <div className="grid-2">
        <QuickCapture onSaved={reload} />
        <div className="stack">
          <section className="card flush">
            <div className="pad card-head"><h3>Follow-up queue: walk-ins first</h3><span className="muted small">{queue.data?.length ?? 0} due</span></div>
            {!queue.data ? <Loading /> : queue.data.length === 0 ? <Empty>All follow-ups done for today.</Empty> : (
              <ul className="list">
                {queue.data.map((l) => (
                  <li key={l.id} className="list-row pad-x clickable-row" onClick={() => setOpen(l.id)}>
                    <div className="grow">
                      <div className="row-gap wrap"><span className="strong">{l.name}</span><span className={`chip-static ${l.source === 'walk_in' ? 'chip-gold' : ''}`}>{SOURCE_LABEL[l.source]}</span><Badge status={l.status} /></div>
                      <div className="muted small">{l.interest || '—'} · {l.assigned_name || 'unassigned'} · attempt {l.follow_up_count + 1}</div>
                    </div>
                    <span className={`small nowrap ${l.next_follow_up < t ? 'crit-text strong' : ''}`}>{l.next_follow_up < t ? `Overdue ${fmtDate(l.next_follow_up)}` : 'Today'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card">
            <h3>Conversion rate by source</h3>
            {stats.data && <HBars max={100} unit="%" rows={stats.data.bySource.map((s) => ({ key: s.source, label: SOURCE_LABEL[s.source], sub: `${s.converted}/${s.total}`, value: s.rate }))} />}
          </section>
        </div>
      </div>
      {walkSop && (
        <section className="card">
          <div className="card-head"><h3>Walk-in SOP</h3><Link to="/sops" className="link small">Run as checklist</Link></div>
          <WalkSopSteps id={walkSop.id} />
        </section>
      )}
      {open && <LeadDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}

function WalkSopSteps({ id }) {
  const sop = useApi(`/sops/${id}`);
  if (!sop.data) return null;
  return <ol className="sop-steps">{sop.data.steps.map((s) => <li key={s.id}>{s.text}{!s.required && <span className="muted small"> (optional)</span>}</li>)}</ol>;
}
