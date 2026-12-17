import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi, useTick } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { ago, elapsed, fmtDate, fmtDateTime, fmtMins, shiftDate, todayStr } from '../format.js';
import { Empty, ErrorNote, Field, HBars, Loading, Modal, Stat, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

function StartModal({ machine, onClose, onDone }) {
  const patients = useApi('/patients');
  const services = useApi('/services');
  const staff = useApi('/users/directory');
  const { user } = useAuth();
  const [form, setForm] = useState({ patient_id: '', service_id: '', operator_id: user.id, planned_minutes: machine.default_minutes, notes: '' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post(`/machines/${machine.id}/start`, form); onDone(); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={`Start ${machine.name}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Patient *" full>
          <Select {...bind('patient_id')} required autoFocus>
            <option value="">Select patient</option>
            {patients.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
          </Select>
        </Field>
        <Field label="Treatment">
          <Select {...bind('service_id')}><option value="">—</option>{services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </Field>
        <Field label="Operator">
          <Select {...bind('operator_id')}>{staff.data?.filter((u) => ['doctor', 'staff'].includes(u.role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        </Field>
        <Field label="Planned minutes"><input type="number" min="1" {...bind('planned_minutes')} /></Field>
        <Field label="Notes"><input {...bind('notes')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary"><Icon name="play" size={16} /> Start timer</button></div>
      </form>
    </Modal>
  );
}

function MachineCard({ m, canRun, canEdit, onStart, onStop, onEdit }) {
  useTick(1000);
  const run = m.running;
  const over = run && (Date.now() - new Date(run.started_at.replace(' ', 'T'))) / 60000 > run.planned_minutes;
  return (
    <section className={`card machine ${run ? 'machine-on' : ''}`}>
      <div className="card-head">
        <div><h3>{m.name}</h3><div className="muted small">{[m.type, m.room].filter(Boolean).join(' · ')}{canEdit && <> · <button className="link small" onClick={() => onEdit(m)}>Edit</button></>}</div></div>
        <span className={`chip-static ${run ? 'chip-gold' : ''}`}>{run ? 'In use' : 'Idle'}</span>
      </div>
      {run ? (
        <div className="machine-run">
          <div className={`timer-clock big ${over ? 'crit-text' : ''}`}>{elapsed(run.started_at)}</div>
          <div className="small"><Link className="link" to={`/patients/${run.patient_id}`}>{run.patient_name}</Link>{run.service_name && ` · ${run.service_name}`}</div>
          <div className="muted small">{run.operator_name} · planned {run.planned_minutes} min{over ? ' · over time' : ''}</div>
          {canRun && <button className="btn btn-sm" onClick={() => onStop(m)}><Icon name="stop" size={14} /> Stop session</button>}
        </div>
      ) : (
        <div className="machine-run">
          <div className="muted small">Last used {m.last_used ? ago(m.last_used) : 'never'}</div>
          {canRun && <button className="btn btn-sm btn-primary" onClick={() => onStart(m)}><Icon name="play" size={14} /> Start session</button>}
        </div>
      )}
      <div className="machine-foot">
        <div><b>{fmtMins(m.minutes_today)}</b><span className="muted small"> today</span></div>
        <div><b>{m.sessions_today}</b><span className="muted small"> sessions</span></div>
        <div><b>{Math.round(m.utilisation)}%</b><span className="muted small"> of 8 h</span></div>
      </div>
      <div className="util"><div style={{ width: `${Math.min(100, m.utilisation)}%` }} /></div>
    </section>
  );
}

/** Add or rename a machine or an AC (owner, admin, manager). */
function DeviceForm({ m, rooms, onClose, onSaved }) {
  const [form, setForm] = useState({ kind: m?.kind || 'ac', name: m?.name || '', type: m?.type || '', room: m?.room || '', default_minutes: m?.default_minutes || 20 });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const ac = form.kind === 'ac';
  const run = async (fn) => { setError(''); try { await fn(); onSaved(); onClose(); } catch (e) { setError(e.message); } };
  const submit = (e) => {
    e.preventDefault();
    const { kind, ...rest } = form;
    const body = ac ? { name: rest.name, room: rest.room } : rest;
    run(() => (m ? api.put(`/machines/${m.id}`, body) : api.post('/machines', { ...body, kind })));
  };
  const remove = () => confirm(`Remove ${m.name}? Its past records stay in the database.`) && run(() => api.put(`/machines/${m.id}`, { active: false }));
  return (
    <Modal title={m ? `Edit ${m.name}` : 'Add AC or machine'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {!m && (
          <Field label="What is it?" full>
            <div className="seg" role="radiogroup" aria-label="What is it?">
              <button type="button" role="radio" aria-checked={ac} className={ac ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, kind: 'ac' }))}>Air conditioner</button>
              <button type="button" role="radio" aria-checked={!ac} className={!ac ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, kind: 'machine' }))}>Treatment machine</button>
            </div>
          </Field>
        )}
        <Field label="Name *"><input {...bind('name')} required autoFocus placeholder={ac ? 'e.g. Laser room AC' : 'e.g. Diode Laser'} /></Field>
        <Field label="Room"><input {...bind('room')} list="machine-rooms" /></Field>
        <datalist id="machine-rooms">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
        {!ac && <Field label="Type"><input {...bind('type')} placeholder="e.g. Laser" /></Field>}
        {!ac && <Field label="Usual session (minutes)"><input type="number" min="1" {...bind('default_minutes')} /></Field>}
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          {m && <button type="button" className="btn btn-danger-text" onClick={remove}>Remove</button>}
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

/** One air conditioner: on / off and how long it has run today. */
function AcCard({ m, canRun, canEdit, onOn, onOff, onEdit }) {
  useTick(1000);
  const run = m.running;
  return (
    <section className={`card machine ${run ? 'machine-on' : ''}`}>
      <div className="card-head">
        <div><h3>{m.name}</h3><div className="muted small">{m.room || 'AC'}</div></div>
        <span className={`chip-static ${run ? 'chip-gold' : ''}`}>{run ? 'On' : 'Off'}</span>
      </div>
      <div className="machine-run">
        {run ? <>
          <div className="timer-clock big">{elapsed(run.started_at)}</div>
          <div className="muted small">On since {fmtDateTime(run.started_at)}{run.operator_name && ` · ${run.operator_name}`}</div>
        </> : <div className="muted small">{m.last_used ? `Last on ${ago(m.last_used)}` : 'Not used yet'}</div>}
        {canRun && (run
          ? <button className="btn btn-sm" onClick={() => onOff(m)}><Icon name="stop" size={14} /> Turn off</button>
          : <button className="btn btn-sm btn-primary" onClick={() => onOn(m)}><Icon name="play" size={14} /> Turn on</button>)}
      </div>
      <div className="machine-foot">
        <div><b>{fmtMins(Math.round(m.minutes_today))}</b><span className="muted small"> running time today</span></div>
        {canEdit && <button className="link small" onClick={() => onEdit(m)}>Edit</button>}
      </div>
    </section>
  );
}

function Report() {
  const [range, setRange] = useState('today');
  const to = todayStr();
  const from = range === 'today' ? to : range === 'week' ? shiftDate(to, -6) : shiftDate(to, -29);
  const rep = useApi(`/machines/report${qs({ from, to })}`);
  if (!rep.data) return <Loading />;
  const machines = rep.data.perMachine.filter((m) => m.kind !== 'ac');
  const acs = rep.data.perMachine.filter((m) => m.kind === 'ac');
  const shown = [...machines, ...acs];
  const days = [...new Set(rep.data.daily.map((d) => d.day))];
  return (
    <div className="stack">
      <Tabs value={range} onChange={setRange} tabs={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'Last 30 days' }]} />
      <div className="grid-2">
        <section className="card">
          <h3>Usage per machine</h3>
          <HBars rows={machines.map((m) => ({ key: m.id, label: m.name, sub: `${m.sessions} sessions · avg ${Math.round(m.avg_minutes)}m`, value: m.minutes, display: fmtMins(m.minutes) }))} />
        </section>
        {acs.length > 0 && (
          <section className="card">
            <h3>AC running time</h3>
            <HBars rows={acs.map((m) => ({ key: m.id, label: m.name, sub: `switched on ${m.sessions} time${m.sessions === 1 ? '' : 's'}`, value: m.minutes, display: fmtMins(m.minutes) }))} />
            <p className="muted small" style={{ margin: 0 }}>Counted after the AC is turned off. Today’s live time is in the Live tab.</p>
          </section>
        )}
        {range !== 'today' && (
          <section className="card flush">
            <div className="pad"><h3>Daily minutes</h3></div>
            <div className="table-wrap">
              <table className="table compact-table">
                <thead><tr><th>Day</th>{shown.map((m) => <th key={m.id} className="num">{m.name}</th>)}</tr></thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d}>
                      <td className="nowrap">{fmtDate(d)}</td>
                      {shown.map((m) => {
                        const v = rep.data.daily.find((x) => x.day === d && x.machine_id === m.id);
                        return <td key={m.id} className="num">{v ? Math.round(v.minutes) : <span className="muted">0</span>}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
      <section className="card flush">
        <div className="pad"><h3>Session log</h3></div>
        {rep.data.sessions.length === 0 ? <Empty>No sessions.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Start</th><th>Machine / AC</th><th>Patient</th><th>Treatment</th><th>Operator</th><th className="num">Minutes</th></tr></thead>
              <tbody>
                {rep.data.sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="nowrap">{fmtDateTime(s.started_at)}</td>
                    <td>{s.machine_name}</td>
                    <td>{s.patient_name ? <Link className="link" to={`/patients/${s.patient_id}`}>{s.patient_name}</Link> : '—'}</td>
                    <td>{s.service_name || '—'}</td>
                    <td>{s.operator_name}</td>
                    <td className="num">{s.ended_at ? Math.round(s.minutes) : <span className="chip-static chip-gold">running</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function Machines() {
  const { can } = useAuth();
  const canRun = can('doctor', 'staff', 'manager', 'receptionist');
  const [tab, setTab] = useState('live');
  const [starting, setStarting] = useState(null);
  const canEdit = can('manager');
  const [device, setDevice] = useState(null); // { m } to edit, {} to add
  const [error, setError] = useState('');
  const list = useApi('/machines', { interval: 30000 });
  const act = async (m, what) => {
    setError('');
    try { await api.post(`/machines/${m.id}/${what}`, {}); list.reload(); } catch (e) { setError(e.message); }
  };
  const stop = (m) => act(m, 'stop');
  const data = (list.data || []).filter((m) => m.kind !== 'ac');
  const acs = (list.data || []).filter((m) => m.kind === 'ac');
  const rooms = [...new Set((list.data || []).map((m) => m.room).filter(Boolean))];
  const total = data.reduce((a, m) => a + m.minutes_today, 0);
  const idle = data.filter((m) => !m.running && m.minutes_today === 0).length;

  return (
    <div className="stack">
      <div className="stats-grid">
        <Stat label="Machines in use now" value={`${data.filter((m) => m.running).length} / ${data.length}`} />
        <Stat label="Machine time today" value={fmtMins(total)} />
        <Stat label="Sessions today" value={data.reduce((a, m) => a + m.sessions_today, 0)} />
        <Stat label="Not used yet today" value={idle} tone={idle ? 'warn' : undefined} sub="Idle 3 h+ alerts the owner" />
        <Stat label="ACs on now" value={`${acs.filter((m) => m.running).length} / ${acs.length}`} sub={`${fmtMins(Math.round(acs.reduce((a, m) => a + m.minutes_today, 0)))} running time today`} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'live', label: 'Live' }, { value: 'report', label: 'Usage report' }]} />
      <ErrorNote error={error || list.error} />
      {tab === 'report' ? <Report /> : !list.data ? <Loading /> : (
        <>
          <div className="toolbar">
            <h3 className="section-title">Air conditioners</h3>
            {canEdit && <button className="btn" onClick={() => setDevice({})}><Icon name="plus" size={18} /> Add AC or machine</button>}
          </div>
          {acs.length === 0 ? <section className="card"><Empty>No AC added yet.{canEdit && ' Add each AC once, then turn it on and off here to track its running time.'}</Empty></section> : (
            <div className="machine-grid">
              {acs.map((m) => <AcCard key={m.id} m={m} canRun={canRun} canEdit={canEdit} onOn={(x) => act(x, 'start')} onOff={stop} onEdit={(x) => setDevice({ m: x })} />)}
            </div>
          )}
          <h3 className="section-title">Treatment machines</h3>
          <div className="machine-grid">
            {data.map((m) => <MachineCard key={m.id} m={m} canRun={canRun} canEdit={canEdit} onStart={setStarting} onStop={stop} onEdit={(x) => setDevice({ m: x })} />)}
          </div>
        </>
      )}
      {device && <DeviceForm m={device.m} rooms={rooms} onClose={() => setDevice(null)} onSaved={list.reload} />}
      {starting && <StartModal machine={starting} onClose={() => setStarting(null)} onDone={list.reload} />}
    </div>
  );
}
