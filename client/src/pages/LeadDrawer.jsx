import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDate, fmtDateTime, SOURCE_LABEL, todayStr } from '../format.js';
import { Badge, Drawer, ErrorNote, Field } from '../components/ui.jsx';
import Select from '../components/Select.jsx';

const NEXT = { new: ['contacted', 'lost'], contacted: ['visited', 'lost'], visited: ['converted', 'lost'], converted: [], lost: ['contacted'] };

export default function LeadDrawer({ id, onClose, onChanged }) {
  const [lead, setLead] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [type, setType] = useState('call');
  const [lostReason, setLostReason] = useState('');
  const [askLost, setAskLost] = useState(false);

  const load = () => api.get(`/leads/${id}`).then(setLead).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn) => {
    setError('');
    try { setLead(await fn()); onChanged?.(); } catch (e) { setError(e.message); }
  };
  const setStatus = (status) => {
    if (status === 'lost' && !askLost) { setAskLost(true); return; }
    if (status === 'converted') return act(() => api.post(`/leads/${id}/convert`));
    act(() => api.put(`/leads/${id}`, { status, lost_reason: lostReason }));
    setAskLost(false);
  };
  const log = (e) => {
    e.preventDefault();
    act(() => api.post(`/leads/${id}/activities`, { type, body: note })).then(() => setNote(''));
  };
  const waText = lead && encodeURIComponent(`Hi ${lead.name.split(' ')[0]}! This is Bonitaa Skin & Hair Clinic. Following up on your enquiry about ${lead.interest || 'our treatments'}. When would be a good time to visit for a free consultation?`);

  return (
    <Drawer title={lead ? lead.name : 'Lead'} onClose={onClose}>
      {!lead ? <div className="muted">Loading…</div> : (
        <div className="stack">
          <div className="row-gap wrap">
            <Badge status={lead.status} />
            <span className={`chip-static ${lead.source === 'walk_in' ? 'chip-gold' : ''}`}>{SOURCE_LABEL[lead.source]}</span>
            <span className="muted small">{lead.channel === 'offline' ? 'Offline · visibility' : 'Digital · leads'}</span>
          </div>
          <dl className="details">
            <div><dt>Phone</dt><dd><a className="link" href={`tel:${lead.phone}`}>{lead.phone}</a></dd></div>
            <div><dt>Interested in</dt><dd>{lead.interest || '—'}</dd></div>
            <div><dt>Assigned to</dt><dd>{lead.assigned_name || '—'}</dd></div>
            <div><dt>Next follow-up</dt><dd className={lead.next_follow_up && lead.next_follow_up < todayStr() ? 'crit-text strong' : ''}>{fmtDate(lead.next_follow_up)}</dd></div>
            <div><dt>Follow-ups done</dt><dd>{lead.follow_up_count}</dd></div>
            <div><dt>Patient record</dt><dd>{lead.patient_id ? <Link className="link" to={`/patients/${lead.patient_id}`}>{lead.patient_code}</Link> : '—'}</dd></div>
          </dl>
          {lead.lost_reason && <div className="alert-warn small">Lost: {lead.lost_reason}</div>}

          {NEXT[lead.status].length > 0 && (
            <div>
              <div className="muted small" style={{ marginBottom: 6 }}>Move to</div>
              <div className="row-gap wrap">
                {NEXT[lead.status].map((s) => (
                  <button key={s} className={`btn btn-sm ${s === 'converted' ? 'btn-primary' : s === 'lost' ? 'btn-danger-text' : ''}`} onClick={() => setStatus(s)}>
                    {s === 'converted' ? 'Convert to patient' : s[0].toUpperCase() + s.slice(1)}
                  </button>
                ))}
                <a className="btn btn-sm" href={`https://wa.me/91${lead.phone.slice(-10)}?text=${waText}`} target="_blank" rel="noreferrer">WhatsApp</a>
              </div>
              {askLost && (
                <div className="row-gap" style={{ marginTop: 8 }}>
                  <Select value={lostReason} onChange={(e) => setLostReason(e.target.value)}>
                    <option value="">Why lost?</option>
                    {['Price too high', 'Went to another clinic', 'Not reachable', 'Not interested now', 'Location too far'].map((r) => <option key={r}>{r}</option>)}
                  </Select>
                  <button className="btn btn-sm btn-danger-text" disabled={!lostReason} onClick={() => setStatus('lost')}>Mark lost</button>
                </div>
              )}
            </div>
          )}

          <form className="card inset" onSubmit={log}>
            <div className="form-grid">
              <Field label="Log a follow-up">
                <Select value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="call">Phone call</option><option value="whatsapp">WhatsApp</option><option value="note">Note</option>
                </Select>
              </Field>
              <Field label="What happened"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Will visit Saturday" /></Field>
            </div>
            <div className="form-actions" style={{ marginTop: 8 }}><button className="btn btn-primary btn-sm">Save</button></div>
            <p className="muted small" style={{ margin: '6px 0 0' }}>Calls and WhatsApps schedule the next follow-up automatically (day 1 → 3 → 7).</p>
          </form>
          <ErrorNote error={error} />

          <div>
            <h3>History</h3>
            <ul className="timeline-simple">
              {lead.activities.map((a) => (
                <li key={a.id}><span className="muted small">{fmtDateTime(a.created_at)} · {a.user_name || 'System'}</span><div>{a.body || a.type}</div></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Drawer>
  );
}
