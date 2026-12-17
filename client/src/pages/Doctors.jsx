import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { fmtTime, todayStr, WEEKDAYS } from '../format.js';
import { ErrorNote, Loading, Modal } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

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
            <Select value={s.weekday} onChange={(e) => set(i, 'weekday', e.target.value)} aria-label="Day">{WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}</Select>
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

/** "Mon–Sat 9:45 AM–8:00 PM", "Sun Off": consecutive days with the same hours folded into one line (week starts Monday). */
function scheduleLines(schedule) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const hours = (n) => schedule.filter((s) => s.weekday === n).map((s) => `${fmtTime(s.start_time)}–${fmtTime(s.end_time)}`).join(', ') || 'Off';
  const lines = [];
  for (const n of order) {
    const h = hours(n); const last = lines[lines.length - 1];
    if (last && last.hours === h) last.to = n; else lines.push({ from: n, to: n, hours: h });
  }
  return lines.map((l) => ({ days: l.from === l.to ? WEEKDAYS[l.from] : `${WEEKDAYS[l.from]}–${WEEKDAYS[l.to]}`, hours: l.hours }));
}

export default function Doctors() {
  const { can } = useAuth();
  const list = useApi('/doctors');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  if (!list.data) return <Loading />;
  return (
    <div className="stack">
      <ErrorNote error={error || list.error} />
      <div className="doctor-grid">
        {list.data.map((d) => {
          const todayHours = d.schedule.filter((s) => s.weekday === new Date().getDay());
          return (
            <section key={d.id} className="card doctor-card">
              <div className="card-head">
                <div className="row-gap">
                  <div className="avatar avatar-lg">{d.name.replace(/^Dr\.\s*/, '').charAt(0)}</div>
                  <div>
                    <h3>{d.name}</h3>
                    <div className="muted small">{d.title || d.specialization}</div>
                  </div>
                </div>
                <span className={`doc-today ${todayHours.length ? 'on' : ''}`}>{todayHours.length ? 'In today' : 'Off today'}</span>
              </div>
              <div className="doctor-load">
                <div><div className="stat-value">{d.today.total}</div><div className="muted small">today</div></div>
                <div><div className="stat-value">{d.today.completed || 0}</div><div className="muted small">seen</div></div>
                <div><div className="stat-value">{d.today.pending || 0}</div><div className="muted small">waiting</div></div>
                <div><div className="stat-value">{d.week_total}</div><div className="muted small">this week</div></div>
              </div>
              {d.week_total > 0 && <WeekLoad week={d.week} />}
              <div className="doc-sched">
                <Icon name="clock" size={16} />
                <div className="doc-sched-lines">
                  {scheduleLines(d.schedule).map((l) => (
                    <div key={l.days}><b>{l.days}</b> <span className={l.hours === 'Off' ? 'muted' : ''}>{l.hours}</span></div>
                  ))}
                </div>
                {can('manager') && <button className="btn btn-sm" onClick={() => setEditing(d)}>Edit</button>}
              </div>
            </section>
          );
        })}
      </div>
      {editing && <ScheduleEditor doctor={editing} onClose={() => setEditing(null)} onSaved={list.reload} />}
    </div>
  );
}
