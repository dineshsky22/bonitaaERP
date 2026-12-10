import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtDate, money0 } from '../format.js';
import { Badge, Empty, ErrorNote, Loading, Modal } from '../components/ui.jsx';

function Decide({ emp, decision, onClose, onDone }) {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const hire = decision === 'hire';
  const submit = async () => {
    setError('');
    try { await api.post(`/hr/probation/${emp.id}/decision`, { decision, notes }); onDone(); onClose(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal title={hire ? `Confirm ${emp.name}` : `Do not hire ${emp.name}`} onClose={onClose}>
      <p className="small">{hire
        ? <>Employment becomes <b>confirmed</b>. The held pay of <b>{money0(emp.pay_held)}</b> (plus this month’s hold) is released in this month’s payroll.</>
        : <>Employment ends and the login is disabled. Held pay is settled according to the agreement.</>}</p>
      <label className="field"><span>Notes for the record</span><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Attendance, patient feedback, skills…" /></label>
      <ErrorNote error={error} />
      <div className="form-actions" style={{ marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className={`btn ${hire ? 'btn-primary' : 'btn-danger'}`} onClick={submit}>{hire ? 'Confirm — hire' : 'Do not hire'}</button>
      </div>
    </Modal>
  );
}

export default function Probation() {
  const { can } = useAuth();
  const list = useApi('/hr/probation');
  const rules = useApi('/hr/rules');
  const [deciding, setDeciding] = useState(null);
  if (!list.data) return <Loading />;
  const total = rules.data?.probation_days || 90;
  const active = list.data.filter((u) => u.employment_status === 'probation');
  const decided = list.data.filter((u) => u.employment_status !== 'probation');
  return (
    <div className="stack">
      <div className="alert-info small">
        <b>{total}-day probation:</b> at the end, the owner decides <b>hire</b> or <b>don’t hire</b>. During probation {rules.data?.pay_hold_percent ?? 20}% of pay is held and released on confirmation.
        LOP rule: leave applied as LOP is deducted 1×, an absence without applying is deducted 2×. <i>Details to be confirmed with Nitin.</i>
      </div>
      {active.length === 0 ? <Empty>No one is on probation.</Empty> : (
        <div className="hire-grid">
          {active.map((u) => {
            const pct = Math.min(100, Math.round((u.days_done / total) * 100));
            const due = u.days_left <= 7;
            return (
              <section key={u.id} className={`card probation-card ${due ? 'due' : ''}`}>
                <div className="row-gap" style={{ justifyContent: 'space-between' }}>
                  <div><div className="strong">{u.name}</div><div className="muted small">{u.title}</div></div>
                  {due ? <span className="chip-static chip-gold">Decision due</span> : <Badge status="probation" />}
                </div>
                <div className="progress"><div style={{ width: `${pct}%` }} /></div>
                <div className="small">Day <b>{u.days_done}</b> of {total} · ends {fmtDate(u.probation_end)} ({u.days_left} days left)</div>
                <dl className="details details-4">
                  <div><dt>Present</dt><dd>{u.present_days} days</dd></div>
                  <div><dt>Late</dt><dd className={u.late_days > 5 ? 'warn-text' : ''}>{u.late_days} days</dd></div>
                  <div><dt>LOP</dt><dd>{u.lop_days} days</dd></div>
                  <div><dt>Tasks done</dt><dd>{u.tasks_done}</dd></div>
                </dl>
                <div className="small">Pay held so far: <b>{money0(u.pay_held)}</b> · joined {fmtDate(u.joining_date)}</div>
                {can() ? (
                  <div className="row-gap">
                    <button className="btn btn-primary btn-sm" onClick={() => setDeciding({ emp: u, decision: 'hire' })}>Hire</button>
                    <button className="btn btn-sm btn-danger-text" onClick={() => setDeciding({ emp: u, decision: 'not_hire' })}>Don’t hire</button>
                  </div>
                ) : <div className="muted small">The owner makes the final decision.</div>}
              </section>
            );
          })}
        </div>
      )}
      {decided.length > 0 && (
        <section className="card flush">
          <div className="pad"><h3>Recent decisions</h3></div>
          <table className="table">
            <thead><tr><th>Name</th><th>Decision</th><th>Date</th><th>Notes</th></tr></thead>
            <tbody>
              {decided.map((u) => (
                <tr key={u.id}><td className="strong">{u.name}</td><td><Badge status={u.employment_status} /></td><td>{fmtDate(u.probation_decision_at)}</td><td className="small">{u.probation_notes || '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {deciding && <Decide {...deciding} onClose={() => setDeciding(null)} onDone={list.reload} />}
    </div>
  );
}
