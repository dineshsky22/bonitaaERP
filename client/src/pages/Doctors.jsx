import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtTime, todayStr, WEEKDAYS } from '../format.js';
import { ErrorNote, Loading, Modal } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { CameraTile } from './Cctv.jsx';

function ScheduleEditor({ doctor, onClose, onSaved }) {
  const [slots, setSlots] = useState(doctor.schedule.map((s) => ({ ...s })));
  const [error, setError] = useState('');
  const set = (i, k, v) => setSlots(slots.map((s, j) => (j === i ? { ...s, [k]: k === 'weekday' ? Number(v) : v } : s)));
  const save = async () => {
    setError('');
    try { await api.put(`/doctors/${doctor.id}/schedule`, { schedule: slots }); onSaved(); onClose(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal title={`Schedule · ${doctor.name}`} onClose={onClose}>
      <div className="stack-sm">
        {slots.map((s, i) => (
          <div key={i} className="row-gap">
            <select value={s.weekday} onChange={(e) => set(i, 'weekday', e.target.value)} aria-label="Day">{WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}</select>
            <input type="time" value={s.start_time} onChange={(e) => set(i, 'start_time', e.target.value)} aria-label="From" />
            <span className="muted">to</span>
            <input type="time" value={s.end_time} onChange={(e) => set(i, 'end_time', e.target.value)} aria-label="To" />
            <button className="icon-btn" onClick={() => setSlots(slots.filter((_, j) => j !== i))} aria-label="Remove slot"><Icon name="close" size={16} /></button>
          </div>
        ))}
        <button className="btn btn-sm" onClick={() => setSlots([...slots, { weekday: 1, start_time: '10:00', end_time: '14:00' }])}>Add slot</button>
      </div>
      <ErrorNote error={error} />
      <div className="form-actions" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save schedule</button></div>
    </Modal>
  );
}

function WeekLoad({ week }) {
  const max = Math.max(...week.map((d) => d.count), 1);
  const t = todayStr();
  return (
    <div className="week-load" role="img" aria-label={`Appointments this week: ${week.map((d) => `${WEEKDAYS[new Date(d.day + 'T00:00:00').getDay()]} ${d.count}`).join(', ')}`}>
      {week.map((d) => (
        <div key={d.day} className={`wl-col ${d.day === t ? 'wl-today' : ''}`} title={`${d.day}: ${d.count} appointments`}>
          <span className="wl-n">{d.count || ''}</span>
          <div className="wl-bar" style={{ height: `${Math.max(2, (d.count / max) * 48)}px` }} />
          <span className="wl-d">{WEEKDAYS[new Date(d.day + 'T00:00:00').getDay()][0]}</span>
        </div>
      ))}
    </div>
  );
}

export default function Doctors() {
  const { can } = useAuth();
  const list = useApi('/doctors');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const toggleMic = async (cam) => {
    setError('');
    try { await api.put(`/monitoring/cameras/${cam.id}`, { mic_enabled: !cam.mic_enabled }); list.reload(); } catch (e) { setError(e.message); }
  };
  if (!list.data) return <Loading />;
  return (
    <div className="stack">
      <ErrorNote error={error || list.error} />
      <div className="doctor-grid">
        {list.data.map((d) => {
          const byDay = WEEKDAYS.map((w, n) => ({ w, slots: d.schedule.filter((s) => s.weekday === n) }));
          const cam = d.room_camera;
          return (
            <section key={d.id} className="card doctor-card">
              <div className="card-head">
                <div className="row-gap">
                  <div className="avatar avatar-lg">{d.name.replace(/^Dr\.\s*/, '').charAt(0)}</div>
                  <div><h3>{d.name}</h3><div className="muted small">{d.title || d.specialization}</div></div>
                </div>
                {can('manager') && <button className="btn btn-sm" onClick={() => setEditing(d)}>Edit schedule</button>}
              </div>
              <div className="doctor-load">
                <div><div className="stat-value">{d.today.total}</div><div className="muted small">patients today</div></div>
                <div><div className="stat-value">{d.today.completed || 0}</div><div className="muted small">seen</div></div>
                <div><div className="stat-value">{d.today.pending || 0}</div><div className="muted small">waiting</div></div>
                <div><div className="stat-value">{d.week_total}</div><div className="muted small">this week</div></div>
              </div>
              <WeekLoad week={d.week} />
              <div>
                <div className="muted small strong" style={{ marginBottom: 4 }}>Weekly schedule</div>
                <div className="sched">
                  {byDay.map(({ w, slots }) => (
                    <div key={w} className={`sched-day ${slots.length ? '' : 'sched-off'}`}>
                      <span className="strong">{w}</span>
                      {slots.length ? slots.map((s, i) => <span key={i} className="small">{fmtTime(s.start_time)}–{fmtTime(s.end_time)}</span>) : <span className="small muted">Off</span>}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="muted small strong" style={{ marginBottom: 4 }}>Consultation room CCTV &amp; mic</div>
                {!cam ? <div className="muted small">No camera assigned to this room.</div>
                  : cam.restricted ? <div className="alert-warn small"><Icon name="cctv" size={14} /> {cam.name}: only this doctor, the manager and the owner can view it.</div>
                  : (
                    <div className="doc-cam">
                      <CameraTile cam={{ ...cam, events_today: cam.events_today ?? 0 }} onOpen={() => {}} />
                      <div className="stack-sm small">
                        <div>AI monitor: <b>{cam.ai_enabled ? 'on' : 'off'}</b></div>
                        <div>Microphone: <b>{!cam.has_mic ? 'not fitted' : cam.mic_enabled ? 'recording' : 'off'}</b></div>
                        {cam.has_mic && can('manager') ? (
                          <button className="btn btn-sm" onClick={() => toggleMic(cam)}><Icon name="mic" size={14} /> {cam.mic_enabled ? 'Turn mic off' : 'Turn mic on'}</button>
                        ) : null}
                        <Link className="link" to="/cctv">Camera access settings</Link>
                      </div>
                    </div>
                  )}
              </div>
            </section>
          );
        })}
      </div>
      <p className="muted small">Patient consent: show a notice in each consultation room when the camera or mic is on. Recordings of consultations are sensitive health data, so keep access to the doctor, manager and owner.</p>
      {editing && <ScheduleEditor doctor={editing} onClose={() => setEditing(null)} onSaved={list.reload} />}
    </div>
  );
}
