import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtDateTime, fmtSecs, todayStr } from '../format.js';
import { Badge, Empty, ErrorNote, Loading, Stat, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import LeadDrawer from './LeadDrawer.jsx';
import Select from '../components/Select.jsx';

function speak(text) {
  if (!('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  u.voice = voices.find((v) => /ta-IN/i.test(v.lang)) || voices.find((v) => /en-IN/i.test(v.lang)) || null;
  u.rate = 0.95;
  window.speechSynthesis.speak(u);
  return true;
}

function IvrFlow({ ivr, editable, onSaved }) {
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try { onSaved(await api.put('/calls/ivr', edit)); setEdit(null); } catch (e) { setError(e.message); }
  };
  if (edit) {
    return (
      <section className="card">
        <h3>Edit IVR</h3>
        <label className="field"><span>Greeting</span><textarea rows={3} value={edit.greeting} onChange={(e) => setEdit({ ...edit, greeting: e.target.value })} /></label>
        <div className="stack-sm" style={{ marginTop: 10 }}>
          {edit.menu.map((m, i) => (
            <div key={i} className="row-gap">
              <input style={{ width: 50 }} value={m.key} onChange={(e) => setEdit({ ...edit, menu: edit.menu.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })} aria-label="Key" />
              <input value={m.label} onChange={(e) => setEdit({ ...edit, menu: edit.menu.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} aria-label="Option" />
              <Select style={{ width: 'auto' }} value={m.route} onChange={(e) => setEdit({ ...edit, menu: edit.menu.map((x, j) => (j === i ? { ...x, route: e.target.value } : x)) })} aria-label="Route to">
                <option value="sales">Sales</option><option value="reception">Reception</option><option value="doctor">Doctor</option>
              </Select>
              <button className="icon-btn" onClick={() => setEdit({ ...edit, menu: edit.menu.filter((_, j) => j !== i) })} aria-label="Remove"><Icon name="close" size={16} /></button>
            </div>
          ))}
          <button className="btn btn-sm" onClick={() => setEdit({ ...edit, menu: [...edit.menu, { key: String(edit.menu.length + 1), label: '', route: 'reception' }] })}>Add option</button>
        </div>
        <label className="field" style={{ marginTop: 10 }}><span>After hours</span><input value={edit.after_hours} onChange={(e) => setEdit({ ...edit, after_hours: e.target.value })} /></label>
        <ErrorNote error={error} />
        <div className="form-actions" style={{ marginTop: 10 }}><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save IVR</button></div>
      </section>
    );
  }
  return (
    <section className="card">
      <div className="card-head">
        <h3>IVR flow</h3>
        <div className="row-gap">
          <button className="btn btn-sm" onClick={() => speak(ivr.greeting) || alert('This browser cannot play speech.')}><Icon name="volume" size={16} /> Play greeting</button>
          {editable && <button className="btn btn-sm" onClick={() => setEdit(structuredClone(ivr))}>Edit</button>}
        </div>
      </div>
      <div className="ivr">
        <div className="ivr-step ivr-greet"><span className="muted small">1 · Caller hears</span><div>“{ivr.greeting}”</div></div>
        <div className="ivr-step"><span className="muted small">2 · Press</span>
          <ul className="ivr-menu">{ivr.menu.map((m) => <li key={m.key}><kbd>{m.key}</kbd> {m.label} <span className="muted small">→ {m.route}</span></li>)}</ul>
        </div>
        <div className="ivr-step"><span className="muted small">3 · ERP logs the call</span><div className="small">Matched to the patient or lead by phone number. Unknown numbers become a new lead. Missed calls raise a call-back alert.</div></div>
      </div>
    </section>
  );
}

export default function Calls() {
  const { can } = useAuth();
  const [tab, setTab] = useState('today');
  const [openLead, setOpenLead] = useState(null);
  const [error, setError] = useState('');
  const filter = tab === 'today' ? { date: todayStr() } : tab === 'pending' ? { pending: 1 } : {};
  const calls = useApi(`/calls${qs(filter)}`, { interval: 30000 });
  const all = useApi(`/calls${qs({ date: todayStr() })}`);
  const ivr = useApi('/calls/ivr');
  const reload = () => { calls.reload(); all.reload(); };
  const act = async (fn) => { setError(''); try { await fn(); reload(); } catch (e) { setError(e.message); } };

  const t = all.data || [];
  const answered = t.filter((c) => c.status === 'answered');
  const pending = t.filter((c) => c.status !== 'answered' && !c.callback_done).length;

  return (
    <div className="stack">
      <div className="stats-grid">
        <Stat label="Calls today" value={t.length} />
        <Stat label="Answered" value={answered.length} sub={t.length ? `${Math.round((answered.length / t.length) * 100)}% answer rate` : ''} tone="good" />
        <Stat label="Call-backs pending" value={pending} tone={pending ? 'crit' : undefined} />
        <Stat label="Avg talk time" value={fmtSecs(answered.length ? Math.round(answered.reduce((a, c) => a + c.duration_sec, 0) / answered.length) : 0)} />
      </div>
      <div className="grid-2 wide-left">
        <div className="stack">
          <div className="toolbar">
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'today', label: 'Today' }, { value: 'pending', label: 'Call back', count: pending || null }, { value: 'all', label: 'All calls' }]} />
            <button className="btn btn-sm" onClick={() => act(() => api.post('/calls/simulate'))}><Icon name="phone" size={16} /> Simulate incoming call</button>
          </div>
          <ErrorNote error={error || calls.error} />
          <section className="card flush">
            {!calls.data ? <Loading /> : calls.data.length === 0 ? <Empty>No calls here.</Empty> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Time</th><th>Caller</th><th>IVR choice</th><th>Status</th><th>Talk</th><th>Linked to</th><th /></tr></thead>
                  <tbody>
                    {calls.data.map((c) => (
                      <tr key={c.id}>
                        <td className="nowrap">{fmtDateTime(c.started_at)}</td>
                        <td><div className="strong">{c.patient_name || c.lead_name || c.from_number}</div><div className="muted small">{c.from_number}</div></td>
                        <td className="small">{c.ivr_option || '—'}</td>
                        <td><Badge status={c.status} />{c.status !== 'answered' && c.callback_done ? <div className="muted small">called back</div> : null}</td>
                        <td className="nowrap">{fmtSecs(c.duration_sec)}</td>
                        <td className="small">
                          {c.patient_id ? <Link className="link" to={`/patients/${c.patient_id}`}>Patient {c.patient_code}</Link>
                            : c.lead_id ? <button className="link-btn" onClick={() => setOpenLead(c.lead_id)}>Lead · {c.lead_status}</button> : '—'}
                        </td>
                        <td className="nowrap">
                          {c.status !== 'answered' && !c.callback_done && (
                            <>
                              <a className="btn btn-sm" href={`tel:${c.from_number}`}>Call</a>{' '}
                              <button className="btn btn-sm btn-primary" onClick={() => act(() => api.put(`/calls/${c.id}`, { callback_done: true }))}>Done</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        <aside className="stack">
          {ivr.data && <IvrFlow ivr={ivr.data} editable={can('manager')} onSaved={ivr.setData} />}
          <section className="card small muted">
            <b>Connecting a real IVR:</b> Exotel, Knowlarity or MyOperator post each call to <code className="code">POST /api/integrations/ivr/calls</code> with the integration key (Settings). The calls then appear here.
          </section>
        </aside>
      </div>
      {openLead && <LeadDrawer id={openLead} onClose={() => setOpenLead(null)} onChanged={reload} />}
    </div>
  );
}
