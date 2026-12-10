import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtMins, money, money0, STATUS_LABEL, todayStr } from '../format.js';
import { Badge, ErrorNote, Loading, Modal, PrintHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const monthName = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function Payslip({ p, onClose }) {
  const lines = [
    ['Monthly salary', money(p.salary)],
    [`Working days (${p.working_days}) · per day`, money(p.per_day)],
    ...(p.not_joined ? [[`Before joining (${p.not_joined} days)`, '—']] : []),
    ['Gross for the month', money(p.gross)],
    [`LOP applied: ${p.lop_applied} day(s) × 1`, `− ${money(p.per_day * p.lop_applied)}`],
    [`Absent without leave: ${p.absent_unapplied} day(s) × 2`, `− ${money(p.lop_deduction - p.per_day * p.lop_applied)}`],
    [`Overtime (${fmtMins(p.ot_minutes)} approved)`, `+ ${money(p.ot_pay)}`],
    ...(p.hold ? [['Probation pay-hold', `− ${money(p.hold)}`]] : []),
    ...(p.hold_release ? [['Pay-hold released on confirmation', `+ ${money(p.hold_release)}`]] : []),
  ];
  return (
    <Modal title={`Payslip · ${p.name}`} onClose={onClose}>
      <div className="payslip print-area">
        <div className="print-head-inline">
          <div className="strong">Bonitaa Skin &amp; Hair Clinic</div>
          <div className="muted small">Payslip for {monthName(p.month)}</div>
        </div>
        <dl className="details">
          <div><dt>Employee</dt><dd>{p.name}</dd></div>
          <div><dt>Code</dt><dd>{p.employee_code}</dd></div>
          <div><dt>Designation</dt><dd>{p.title}</dd></div>
          <div><dt>Status</dt><dd>{STATUS_LABEL[p.employment_status]}</dd></div>
          <div><dt>Days present</dt><dd>{p.present} / {p.working_days - p.not_joined}{p.provisional_days ? ` (+${p.provisional_days} upcoming)` : ''}</dd></div>
          <div><dt>Paid leave</dt><dd>{p.paid_leave}</dd></div>
        </dl>
        <table className="table compact-table">
          <tbody>
            {lines.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num nowrap">{v}</td></tr>)}
            <tr className="total-row"><td className="strong">Net pay</td><td className="num strong">{money(p.net_pay)}</td></tr>
          </tbody>
        </table>
      </div>
      <div className="form-actions no-print" style={{ marginTop: 12 }}><button className="btn" onClick={() => window.print()}><Icon name="print" size={16} /> Print</button></div>
    </Modal>
  );
}

export default function Payroll() {
  const { can } = useAuth();
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [slip, setSlip] = useState(null);
  const [error, setError] = useState('');
  const pay = useApi(`/hr/payroll?month=${month}`);
  const finalize = async () => {
    if (!window.confirm(`Finalize payroll for ${monthName(month)}? Figures will be locked.`)) return;
    setError('');
    try { await api.post('/hr/payroll/finalize', { month }); pay.reload(); } catch (e) { setError(e.message); }
  };
  const d = pay.data;
  const sum = (k) => d?.rows.reduce((a, r) => a + (r[k] || 0), 0) || 0;
  const current = month === todayStr().slice(0, 7);

  return (
    <div className="stack">
      <PrintHeader title={`Payroll · ${monthName(month)}`} />
      {d && !d.rules.rules_confirmed && (
        <div className="alert-warn no-print">
          <b>To confirm with Nitin:</b> the LOP and probation pay-hold rules below are our reading of “LOP → 1x, no LOP → 2x”.
          Change them in <Link className="link" to="/settings">Settings → HR rules</Link> once confirmed.
        </div>
      )}
      <div className="toolbar no-print">
        <label className="row-gap"><span className="muted small">Month</span><input type="month" value={month} max={todayStr().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} /></label>
        <div className="row-gap">
          {d?.finalized ? <span className="chip-static chip-gold">Finalized</span> : current ? <span className="muted small">Running month: upcoming days are counted as present</span> : null}
          <button className="btn" onClick={() => window.print()}><Icon name="print" size={18} /> Print</button>
          {can() && d && !d.finalized && !current && <button className="btn btn-primary" onClick={finalize}>Finalize month</button>}
        </div>
      </div>
      <ErrorNote error={error || pay.error} />
      {d && (
        <div className="rule-strip">
          <span>Absent with LOP applied: <b>{d.rules.lop_multiplier_applied}× day’s pay</b></span>
          <span>Absent without applying: <b>{d.rules.lop_multiplier_unapplied}× day’s pay</b></span>
          <span>Probation pay-hold: <b>{d.rules.pay_hold_percent}%</b>, released on confirmation</span>
          <span>OT: <b>{d.rules.ot_rate_multiplier}×</b> hourly, approved only</span>
        </div>
      )}
      {!d ? <Loading /> : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Employee</th><th className="num">Salary</th><th className="num">Present</th><th className="num">LOP ×1</th><th className="num">No-leave ×2</th>
                  <th className="num">Deduction</th><th className="num">OT pay</th><th className="num">Hold</th><th className="num">Net pay</th><th className="no-print" /></tr>
              </thead>
              <tbody>
                {d.rows.map((p) => (
                  <tr key={p.user_id}>
                    <td><div className="strong">{p.name}</div><div className="muted small">{p.title} {p.employment_status !== 'confirmed' && <Badge status={p.employment_status} />}</div></td>
                    <td className="num">{money0(p.salary)}</td>
                    <td className="num">{p.present}/{p.working_days - p.not_joined - p.provisional_days}</td>
                    <td className="num">{p.lop_applied || '—'}</td>
                    <td className={`num ${p.absent_unapplied ? 'crit-text strong' : ''}`}>{p.absent_unapplied || '—'}</td>
                    <td className="num">{p.lop_deduction ? `− ${money0(p.lop_deduction)}` : '—'}</td>
                    <td className="num">{p.ot_pay ? `+ ${money0(p.ot_pay)}` : '—'}</td>
                    <td className="num">{p.hold ? `− ${money0(p.hold)}` : p.hold_release ? <span className="good-text">+ {money0(p.hold_release)}</span> : '—'}</td>
                    <td className="num strong">{money0(p.net_pay)}</td>
                    <td className="no-print"><button className="btn btn-sm" onClick={() => setSlip(p)}>Payslip</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="total-row"><td>Total ({d.rows.length})</td><td className="num">{money0(sum('salary'))}</td><td /><td /><td />
                  <td className="num">− {money0(sum('lop_deduction'))}</td><td className="num">+ {money0(sum('ot_pay'))}</td><td className="num">− {money0(sum('hold'))}</td>
                  <td className="num strong">{money0(sum('net_pay'))}</td><td className="no-print" /></tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
      {slip && <Payslip p={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
