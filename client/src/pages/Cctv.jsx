import { useState } from 'react';
import { api, qs } from '../api.js';
import { useApi, useTick } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtDateTime, todayStr, ROLE_LABEL } from '../format.js';
import { Badge, Empty, ErrorNote, Field, Loading, Modal, Stat, HBars } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import CctvPlayback, { secsOf } from './CctvPlayback.jsx';
import { LiveBanner, LiveSetup, LiveVideo, useLiveStatus } from './CctvLive.jsx';
import Select from '../components/Select.jsx';

export function CameraTile({ cam, onOpen, live }) {
  useTick(1000);
  const now = new Date();
  return (
    <button className={`cam ${cam.status !== 'online' && !live ? 'cam-off' : ''}`} onClick={() => onOpen(cam)}>
      {live || <div className="cam-screen">
        {cam.status === 'online' ? (
          <>
            <div className="cam-noise" />
            <span className="cam-live">● LIVE</span>
            <span className="cam-time">{now.toLocaleTimeString('en-IN')}</span>
            {cam.ai_enabled ? <span className="cam-ai">AI watching</span> : <span className="cam-ai cam-ai-off">AI off</span>}
            {cam.has_mic ? <span className={`cam-mic ${cam.mic_enabled ? 'on' : ''}`} title={cam.mic_enabled ? 'Mic on' : 'Mic off'}><Icon name="mic" size={14} /></span> : null}
          </>
        ) : <span className="cam-nosignal">No signal</span>}
      </div>}
      <div className="cam-info">
        <span className="strong">{cam.name}</span>
        <span className="muted small">{cam.events_today} events today</span>
      </div>
    </button>
  );
}

function CameraSettings({ cam, onClose, onSaved, live }) {
  const { can } = useAuth();
  const doctors = useApi('/users/doctors');
  const [form, setForm] = useState({ ai_enabled: !!cam.ai_enabled, mic_enabled: !!cam.mic_enabled, doctor_id: cam.doctor_id ?? '', view_roles: cam.view_roles.split(',') });
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await api.put(`/monitoring/cameras/${cam.id}`, { ...form, view_roles: form.view_roles.join(','), doctor_id: form.doctor_id || null });
      onSaved(); onClose();
    } catch (e) { setError(e.message); }
  };
  const toggleRole = (r) => setForm((f) => ({ ...f, view_roles: f.view_roles.includes(r) ? f.view_roles.filter((x) => x !== r) : [...f.view_roles, r] }));
  return (
    <Modal title={cam.name} onClose={onClose}>
      {live || <div className="cam-screen big-screen">
        {cam.status === 'online' ? <><div className="cam-noise" /><span className="cam-live">● LIVE</span>
          <span className="cam-center muted small">{cam.stream_url ? 'Live stream' : 'Demo feed. Connect the RTSP/HLS stream URL from the NVR to show video here.'}</span></>
          : <span className="cam-nosignal">No signal</span>}
      </div>}
      {can('manager') && (
        <div className="form-grid" style={{ marginTop: 16 }}>
          <label className="check"><input type="checkbox" checked={form.ai_enabled} onChange={(e) => setForm({ ...form, ai_enabled: e.target.checked })} /> AI monitoring on this camera</label>
          {cam.has_mic ? <label className="check"><input type="checkbox" checked={form.mic_enabled} onChange={(e) => setForm({ ...form, mic_enabled: e.target.checked })} /> Microphone (audio) on</label> : <span className="muted small">No microphone on this camera</span>}
          <Field label="Doctor's room">
            <Select value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}>
              <option value="">Not a doctor room</option>
              {doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <div className="field">
            <span>Who can view</span>
            <div className="row-gap wrap">
              {['owner', 'manager', 'admin'].map((r) => (
                <label key={r} className="check"><input type="checkbox" checked={form.view_roles.includes(r)} onChange={() => toggleRole(r)} disabled={r === 'owner'} /> {ROLE_LABEL[r]}</label>
              ))}
            </div>
            <small className="muted">The assigned doctor can always view their own room.</small>
          </div>
          <div className="field-full"><ErrorNote error={error} /></div>
          <div className="form-actions field-full"><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></div>
        </div>
      )}
    </Modal>
  );
}

export default function Cctv() {
  const { isSuper } = useAuth();
  const live = useLiveStatus();
  const [setupOpen, setSetupOpen] = useState(false);
  const [date, setDate] = useState(todayStr());
  const [severity, setSeverity] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [cam, setCam] = useState(null);
  const [playReq, setPlayReq] = useState(null);
  const [error, setError] = useState('');
  const cams = useApi('/monitoring/cameras', { interval: 30000 });
  const summary = useApi('/monitoring/summary', { interval: 15000 });
  const events = useApi(`/monitoring/events${qs({ date, severity, open: openOnly ? 1 : '' })}`, { interval: 15000 });
  const refresh = () => { cams.reload(); summary.reload(); events.reload(); };

  const ack = async (e) => { try { await api.post(`/monitoring/events/${e.id}/ack`); refresh(); } catch (er) { setError(er.message); } };
  const simulate = async () => { try { await api.post('/monitoring/simulate'); refresh(); } catch (er) { setError(er.message); } };
  const toggleSim = async () => { try { await api.put('/monitoring/simulator', { enabled: !summary.data?.simulator }); refresh(); } catch (er) { setError(er.message); } };

  const s = summary.data;
  return (
    <div className="stack">
      <div className="flow">
        <div className="flow-step"><Icon name="cctv" /><div><b>CCTV feeds</b><span>{cams.data?.filter((c) => c.status === 'online').length ?? '–'} cameras live</span></div></div>
        <div className="flow-arrow">→</div>
        <div className="flow-step"><Icon name="sparkle" /><div><b>AI watches staff activity</b><span>Flags events automatically</span></div></div>
        <div className="flow-arrow">→</div>
        <div className="flow-step"><Icon name="bell" /><div><b>Owner alerted</b><span>Medium &amp; high events</span></div></div>
        <div className="flow-arrow">→</div>
        <div className="flow-step"><Icon name="sop" /><div><b>Logged in ERP</b><span>Every event, with who acknowledged</span></div></div>
      </div>

      {s && (
        <div className="stats-grid">
          <Stat label="High severity today" value={s.today.high} tone={s.today.high ? 'crit' : undefined} />
          <Stat label="Medium today" value={s.today.medium} tone={s.today.medium ? 'warn' : undefined} />
          <Stat label="Low / info today" value={s.today.low} />
          <Stat label="Waiting for acknowledgement" value={s.open} tone={s.open ? 'warn' : undefined} />
        </div>
      )}
      <ErrorNote error={error || cams.error || events.error} />

      <section className="card">
        <div className="card-head">
          <h3>Cameras</h3>
          <div className="row-gap">
            <label className="check small"><input type="checkbox" checked={!!s?.simulator} onChange={toggleSim} /> Demo AI simulator</label>
            <button className="btn btn-sm" onClick={simulate}><Icon name="sparkle" size={16} /> Simulate AI event</button>
          </div>
        </div>
        <LiveBanner status={live.status} isSuper={isSuper} onSetup={() => setSetupOpen(true)} />
        {!cams.data ? <Loading /> : <div className="cam-grid">{cams.data.map((c) => (
          <CameraTile key={c.id} cam={c} onOpen={setCam} live={live.canPlay(c) && !cam ? <LiveVideo cam={c} coords={live.coords} /> : null} />
        ))}</div>}
      </section>

      {cams.data?.length > 0 && <CctvPlayback cams={cams.data} request={playReq} />}

      <div className="grid-2 wide-left">
        <section className="card flush">
          <div className="pad card-head">
            <h3>AI event log</h3>
            <div className="row-gap wrap">
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 150 }} />
              <Select value={severity} onChange={(e) => setSeverity(e.target.value)} style={{ width: 'auto' }}>
                <option value="">All severities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
              </Select>
              <label className="check small"><input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open only</label>
            </div>
          </div>
          {!events.data ? <Loading /> : events.data.length === 0 ? <Empty>No events for this filter.</Empty> : (
            <ul className="list event-list">
              {events.data.map((e) => (
                <li key={e.id} className="list-row pad-x">
                  <span className={`sev sev-${e.severity}`} aria-label={`${e.severity} severity`} />
                  <div className="grow">
                    <div className="row-gap wrap"><span className="strong">{e.label}</span><Badge status={e.severity} /><span className="muted small">{e.camera_name}</span></div>
                    <div className="small">{e.description}</div>
                    <div className="muted small">{fmtDateTime(e.occurred_at)}{e.confidence ? ` · AI confidence ${Math.round(e.confidence * 100)}%` : ''}{e.source === 'manual' ? ' · flagged manually' : ''}
                      {e.acknowledged_at && ` · ✓ ${e.acknowledged_by_name}`}</div>
                  </div>
                  <div className="actions">
                    {e.camera_id && <button className="btn btn-sm" onClick={() => {
                      setPlayReq({ camera_id: e.camera_id, date: e.occurred_at.slice(0, 10), t: secsOf(e.occurred_at) - 10, at: Date.now() });
                      document.getElementById('cctv-playback')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}><Icon name="play" size={14} /> View clip</button>}
                    {!e.acknowledged_at && <button className="btn btn-sm" onClick={() => ack(e)}><Icon name="check" size={16} /> Acknowledge</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="stack">
          <section className="card">
            <h3>This month by type</h3>
            {s?.byType?.length ? <HBars rows={s.byType.map((x) => ({ key: x.type, label: x.label, value: x.n }))} /> : <Empty>No events yet.</Empty>}
          </section>
          <section className="card small">
            <h3>Connecting the real AI</h3>
            <p className="muted">The vision AI (NVR box or cloud service) sends each detection to the ERP:</p>
            <pre className="code">POST /api/integrations/cctv/events{'\n'}x-api-key: &lt;key from Settings&gt;{'\n'}{'{'} "type": "reception_unattended",{'\n'}  "camera_id": 1, "severity": "high",{'\n'}  "description": "…" {'}'}</pre>
            <p className="muted">Turn off the demo simulator once real events flow in.</p>
          </section>
        </aside>
      </div>

      {cam && <CameraSettings cam={cam} onClose={() => setCam(null)} onSaved={refresh}
        live={live.canPlay(cam) ? <LiveVideo cam={cam} coords={live.coords} withAudio className="big-screen" /> : null} />}
      {setupOpen && <LiveSetup status={live.status} onClose={() => setSetupOpen(false)} onChanged={() => { live.reload(); refresh(); }} />}
    </div>
  );
}
