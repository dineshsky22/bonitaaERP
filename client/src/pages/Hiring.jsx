import { useRef, useState } from 'react';
import { api, openFile } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtDate, money0, todayStr } from '../format.js';
import { Badge, Drawer, ErrorNote, Loading, Modal, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

function Agreement({ emp, onClose }) {
  const r = emp.rules;
  return (
    <Modal title="Employment agreement" onClose={onClose} wide>
      <div className="agreement print-area">
        <h2 style={{ textAlign: 'center' }}>Employment Agreement</h2>
        <p>This agreement is made on <b>{fmtDate(todayStr())}</b> between <b>Bonitaa Skin &amp; Hair Clinic</b>, Coimbatore (“the Clinic”) and <b>{emp.name}</b> (“the Employee”).</p>
        <ol>
          <li><b>Role.</b> The Employee joins as <b>{emp.title || '________'}</b>, employee code {emp.employee_code || '________'}, reporting as per the Clinic’s organisation chart.</li>
          <li><b>Salary.</b> Monthly salary of <b>{emp.salary ? money0(emp.salary) : '________'}</b>, paid by the 7th of the following month.</li>
          <li><b>Shift.</b> {emp.shift_start || '10:00'} to {emp.shift_end || '19:00'}, {r.shift_hours} hours, with a {r.grace_minutes}-minute grace period. One weekly off.</li>
          <li><b>Probation.</b> The first <b>{r.probation_days} days</b> are probation. At the end the Clinic decides to confirm or not confirm employment.
            During probation <b>{r.pay_hold_percent}%</b> of monthly pay is held and released in full on confirmation.</li>
          <li><b>Leave and loss of pay.</b> Leave must be applied for in advance. A day taken as LOP after applying is deducted at {r.lop_multiplier_applied}× the day’s pay.
            An absence without applying is deducted at <b>{r.lop_multiplier_unapplied}×</b> the day’s pay.</li>
          <li><b>Overtime.</b> Approved overtime beyond {r.ot_min_minutes} minutes is paid at {r.ot_rate_multiplier}× the hourly rate.</li>
          <li><b>Documents.</b> The Employee has submitted a police clearance certificate, Aadhaar and PAN, six months of bank statements or payslips, and 10th, 12th, UG (and PG if applicable) marksheets. Originals have been seen.</li>
          <li><b>Confidentiality.</b> Patient information, treatment records, photos and prices are confidential during and after employment.</li>
          <li><b>CCTV.</b> The Employee understands that clinic areas are monitored by CCTV with AI alerts for safety and service quality.</li>
          <li><b>Notice.</b> After confirmation either side gives 30 days’ notice. During probation, 7 days.</li>
        </ol>
        <div className="sign-row">
          <div><div className="sign-line" />For Bonitaa Skin &amp; Hair Clinic</div>
          <div><div className="sign-line" />{emp.name}</div>
        </div>
        <p className="muted small no-print">Template for the demo. Have it reviewed before use.</p>
      </div>
      <div className="form-actions no-print" style={{ marginTop: 12 }}><button className="btn" onClick={() => window.print()}><Icon name="print" size={16} /> Print agreement</button></div>
    </Modal>
  );
}

function DocRow({ d, onChange }) {
  const input = useRef(null);
  const [error, setError] = useState('');
  const act = async (fn) => { setError(''); try { await fn(); onChange(); } catch (e) { setError(e.message); } };
  const upload = (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setError('File is larger than 5 MB'); return; }
    const reader = new FileReader();
    reader.onload = () => act(() => api.post(`/hr/docs/${d.id}/upload`, { file_name: file.name, data: reader.result }));
    reader.readAsDataURL(file);
  };
  return (
    <li className={`doc-row doc-${d.status}`}>
      <span className="doc-tick" aria-hidden="true">{d.status === 'verified' ? '✓' : d.status === 'received' ? '•' : ''}</span>
      <div className="grow">
        <div className="strong">{d.label}{!d.required && <span className="muted small"> · optional</span>}</div>
        <div className="muted small">
          <Badge status={d.status} />
          {d.file_name && <> · <button className="link-btn" onClick={() => act(() => openFile(`/hr/docs/${d.id}/file`))}>{d.file_name}</button></>}
          {d.verified_by_name && <> · verified by {d.verified_by_name}</>}
        </div>
        {error && <div className="crit-text small">{error}</div>}
      </div>
      {d.type !== 'agreement' && (
        <div className="row-gap">
          <input ref={input} type="file" accept="image/*,application/pdf" hidden onChange={(e) => upload(e.target.files[0])} />
          <button className="btn btn-sm" onClick={() => input.current.click()} title="Upload scan"><Icon name="upload" size={14} /></button>
          {d.status === 'pending' && <button className="btn btn-sm" onClick={() => act(() => api.put(`/hr/docs/${d.id}`, { status: 'received' }))}>Received</button>}
          {d.status !== 'verified' && <button className="btn btn-sm btn-primary" onClick={() => act(() => api.put(`/hr/docs/${d.id}`, { status: 'verified' }))}>Original verified</button>}
          {d.status === 'verified' && <button className="link-btn small" onClick={() => act(() => api.put(`/hr/docs/${d.id}`, { status: 'received' }))}>Undo</button>}
        </div>
      )}
    </li>
  );
}

function EmployeeChecklist({ id, onClose, onChanged }) {
  const emp = useApi(`/hr/hiring/${id}`);
  const [showAgreement, setShowAgreement] = useState(false);
  const [joining, setJoining] = useState(todayStr());
  const [error, setError] = useState('');
  const reload = () => { emp.reload(); onChanged(); };
  const act = async (fn) => { setError(''); try { await fn(); reload(); } catch (e) { setError(e.message); } };
  const e = emp.data;
  const pending = e?.documents.filter((d) => d.required && d.status !== 'verified') || [];
  return (
    <Drawer title={e ? e.name : 'Employee'} onClose={onClose}>
      {!e ? <Loading /> : (
        <div className="stack">
          <div className="row-gap wrap"><Badge status={e.employment_status} /><span className="muted small">{e.title} · {e.employee_code}</span></div>
          <ul className="doc-list">{e.documents.map((d) => <DocRow key={d.type} d={d} onChange={reload} />)}</ul>
          <div className="card inset stack-sm">
            <div className="strong">Agreement</div>
            <div className="row-gap wrap">
              <button className="btn btn-sm" onClick={() => setShowAgreement(true)}><Icon name="print" size={14} /> Print agreement</button>
              {e.agreement_signed_at ? <span className="good-text small">✓ Signed on {fmtDate(e.agreement_signed_at)}</span>
                : <button className="btn btn-sm btn-primary" onClick={() => act(() => api.post(`/hr/hiring/${e.id}/agreement-signed`))}>Mark signed</button>}
            </div>
          </div>
          {e.employment_status === 'onboarding' && (
            <div className="card inset stack-sm">
              <div className="strong">Confirm joining and start {e.rules.probation_days}-day probation</div>
              {pending.length > 0 && <div className="alert-warn small">Waiting for {pending.length}: {pending.map((d) => d.label.split(' (')[0]).join(', ')}</div>}
              <div className="row-gap">
                <input type="date" value={joining} onChange={(ev) => setJoining(ev.target.value)} style={{ width: 'auto' }} aria-label="Joining date" />
                <button className="btn btn-primary" disabled={pending.length > 0} onClick={() => act(() => api.post(`/hr/hiring/${e.id}/start-probation`, { joining_date: joining }))}>Start probation</button>
              </div>
            </div>
          )}
          <ErrorNote error={error} />
        </div>
      )}
      {showAgreement && e && <Agreement emp={e} onClose={() => setShowAgreement(false)} />}
    </Drawer>
  );
}

export default function Hiring() {
  const list = useApi('/hr/hiring');
  const [filter, setFilter] = useState('open');
  const [open, setOpen] = useState(null);
  if (!list.data) return <Loading />;
  const rows = list.data.filter((u) => filter === 'all' || ['onboarding', 'probation'].includes(u.employment_status) || u.docs_verified < u.docs_required);
  return (
    <div className="stack">
      <div className="toolbar">
        <Tabs value={filter} onChange={setFilter} tabs={[{ value: 'open', label: 'Needs action' }, { value: 'all', label: 'All staff' }]} />
        <span className="muted small">To add a new joiner, go to Staff &amp; logins → Add staff (status Onboarding).</span>
      </div>
      <div className="alert-info small">
        No joining until every original is seen: <b>PCC, Aadhaar, PAN, 6 months of bank statements or payslips, 10th, 12th and UG marksheets (PG if any) and the signed agreement.</b>
      </div>
      <div className="hire-grid">
        {rows.map((u) => {
          const pct = Math.round((u.docs_verified / u.docs_required) * 100);
          return (
            <button key={u.id} className="card hire-card" onClick={() => setOpen(u.id)}>
              <div className="row-gap" style={{ justifyContent: 'space-between' }}>
                <span className="strong">{u.name}</span><Badge status={u.employment_status} />
              </div>
              <div className="muted small">{u.title} · {u.employment_status === 'onboarding' ? (u.joining_date ? `joins ${fmtDate(u.joining_date)}` : 'not joined yet') : `joined ${fmtDate(u.joining_date)}`}</div>
              <div className="progress"><div style={{ width: `${pct}%` }} className={pct === 100 ? 'done' : ''} /></div>
              <div className="small">{u.docs_verified} of {u.docs_required} documents verified{u.agreement_signed_at ? ' · agreement signed' : ''}</div>
            </button>
          );
        })}
        {rows.length === 0 && <div className="muted">Everyone’s documents are complete.</div>}
      </div>
      {open && <EmployeeChecklist id={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
    </div>
  );
}
