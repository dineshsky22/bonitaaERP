import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { Badge, ErrorNote, Loading } from '../components/ui.jsx';
import { fmtDate, fmtMins, fmtTime, todayStr } from '../format.js';
import Select from '../components/Select.jsx';

const PX = 1.4; // pixels per minute on the timeline
const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const shift = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dayName = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' });

/** One doctor's day: appointments, free time to book, tasks due, and the week at a glance. */
export default function DoctorSchedule() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [doctors, setDoctors] = useState([]);
  const doctorId = params.get('doctor') || (user.role === 'doctor' ? String(user.id) : '');
  const date = params.get('date') || todayStr();
  const set = (patch) => setParams({ doctor: doctorId, date, ...patch }, { replace: true });

  useEffect(() => {
    api.get('/users/doctors').then((d) => {
      setDoctors(d);
      if (!doctorId && d.length) setParams({ doctor: String(d[0].id), date }, { replace: true });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const day = useApi(doctorId ? `/doctors/${doctorId}/day${qs({ date })}` : null, { interval: 60000 });
  const p = day.data;

  return (
    <div className="stack">
      <div className="toolbar wrap">
        {/* The screen title is already in the top bar, so only the hint is shown here. */}
        <p className="muted" style={{ margin: 0 }}>Appointments, free time to book and tasks for one doctor, one day at a time.</p>
        <div className="sched-controls">
          <Select value={doctorId} onChange={(e) => set({ doctor: e.target.value })} aria-label="Doctor" className="sched-doctor">
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <div className="date-stepper">
            <button className="icon-btn" onClick={() => set({ date: shift(date, -1) })} aria-label="Previous day">‹</button>
            <input type="date" value={date} onChange={(e) => set({ date: e.target.value || todayStr() })} aria-label="Date" />
            <button className="icon-btn" onClick={() => set({ date: shift(date, 1) })} aria-label="Next day">›</button>
          </div>
          {date !== todayStr() && <button className="btn btn-sm" onClick={() => set({ date: todayStr() })}>Today</button>}
        </div>
      </div>
      <ErrorNote error={day.error} />
      {!p ? <Loading /> : (
        <>
          <div className="week-strip" role="tablist" aria-label="Week">
            {p.week.map((w) => {
              const pctBooked = w.working_min ? Math.round((w.booked_min / w.working_min) * 100) : 0;
              return (
                <button key={w.date} role="tab" aria-selected={w.date === date} className={`week-day ${w.date === date ? 'on' : ''} ${w.date === todayStr() ? 'today' : ''}`} onClick={() => set({ date: w.date })}>
                  <span className="small strong">{dayName(w.date)} {Number(w.date.slice(8))}</span>
                  {w.working_min ? (
                    <>
                      <span className="week-bar" title={`${pctBooked}% booked`}><i style={{ width: `${pctBooked}%` }} /></span>
                      <span className="small muted">{w.appointments} appt · {fmtMins(w.free_min)} free</span>
                    </>
                  ) : <span className="small muted">{w.appointments ? `Off · ${w.appointments} appt` : 'Off'}</span>}
                </button>
              );
            })}
          </div>

          <div className="sched-layout">
            <section className="card">
              <div className="card-head">
                <h3>{p.doctor.name} · {fmtDate(p.date)}</h3>
                <span className="muted small">{p.hours.length ? p.hours.map((h) => `${fmtTime(h.start_time)}–${fmtTime(h.end_time)}`).join(', ') : 'Not a working day'}</span>
              </div>
              {p.hours.length === 0 && !p.appointments.length ? <div className="empty">No clinic hours on this day. Set working hours on the Doctors page.</div> : (
                <Timeline p={p} doctorId={doctorId} />
              )}
            </section>
            <div className="stack">
              <section className="card stack-sm">
                <h3>Day summary</h3>
                <div className="sched-facts">
                  <div><span className="muted small">Appointments</span><b>{p.appointments.length}</b></div>
                  <div><span className="muted small">Booked</span><b>{fmtMins(p.booked_min)}</b></div>
                  <div><span className="muted small">Free to book</span><b className="good-text">{fmtMins(p.free_min)}</b></div>
                  <div><span className="muted small">Utilisation</span><b>{p.working_min ? Math.round((p.booked_min / p.working_min) * 100) : 0}%</b></div>
                </div>
                {p.free_windows.length > 0 && (
                  <div className="small">
                    <div className="muted" style={{ marginBottom: 4 }}>Free slots</div>
                    <div className="row-gap wrap">
                      {p.free_windows.map((f) => (
                        <Link key={f.from} className="chip-free" to={`/appointments${qs({ new: 1, doctor: doctorId, date: p.date, time: f.from })}`}>{fmtTime(f.from)}–{fmtTime(f.to)}</Link>
                      ))}
                    </div>
                  </div>
                )}
              </section>
              {p.tasks && (
                <section className="card stack-sm">
                  <div className="card-head"><h3>Tasks due</h3><Link to="/tasks" className="link small">All tasks</Link></div>
                  {p.tasks.length === 0 ? <p className="muted small">No open tasks due.</p> : (
                    <ul className="list">
                      {p.tasks.map((t) => {
                        const overdue = t.due_date && t.due_date < p.date;
                        return (
                          <li key={t.id} className="list-row">
                            <span className={`sev sev-${t.priority === 'high' ? 'high' : t.priority === 'medium' ? 'medium' : 'low'}`} aria-hidden="true" />
                            <div className="grow"><div className="strong small">{t.title}</div>
                              <div className="muted small">{t.patient ? `${t.patient} · ` : ''}{t.due_date ? <span className={overdue ? 'crit-text' : ''}>{overdue ? 'overdue since ' : 'due '}{fmtDate(t.due_date)}</span> : 'no due date'}</div></div>
                            <Badge status={t.status} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Timeline({ p, doctorId }) {
  const starts = [...p.hours.map((h) => toMin(h.start_time)), ...p.appointments.map((a) => toMin(a.time))];
  const ends = [...p.hours.map((h) => toMin(h.end_time)), ...p.appointments.map((a) => toMin(a.time) + a.duration_min)];
  const from = Math.floor(Math.min(...starts) / 60) * 60;
  const to = Math.ceil(Math.max(...ends) / 60) * 60;
  const hours = [];
  for (let m = from; m <= to; m += 60) hours.push(m);
  const y = (m) => (m - from) * PX;
  // If a booking runs into the next one, cut its card where the next starts so cards never sit on top of each other.
  const sorted = [...p.appointments].sort((a, b) => toMin(a.time) - toMin(b.time));
  const cards = sorted.map((a, i) => {
    const start = toMin(a.time);
    const next = sorted.slice(i + 1).find((b) => toMin(b.time) > start);
    const end = Math.min(start + a.duration_min, next ? toMin(next.time) : Infinity);
    return { a, top: y(start) + 2, height: Math.max((end - start) * PX - 4, 22) };
  });
  return (
    <div className="timeline" style={{ height: y(to) + 8 }}>
      {hours.map((m) => (
        <div key={m} className="tl-hour" style={{ top: y(m) }}><span>{fmtTime(`${String(m / 60).padStart(2, '0')}:00`)}</span></div>
      ))}
      {p.free_windows.map((f) => (
        <Link key={`f${f.from}`} className="tl-free" style={{ top: y(toMin(f.from)), height: Math.max(y(toMin(f.to)) - y(toMin(f.from)) - 2, 14) }}
          to={`/appointments${qs({ new: 1, doctor: doctorId, date: p.date, time: f.from })}`}>
          Free {fmtTime(f.from)}–{fmtTime(f.to)} · Book
        </Link>
      ))}
      {cards.map(({ a, top, height }) => (
        <div key={a.id} className={`tl-appt tl-${a.status}${height < 44 ? ' tl-short' : ''}`} style={{ top, height }}
          title={`${fmtTime(a.time)} ${a.patient} · ${a.service || 'Consultation'} (${a.duration_min} min)`}>
          <b>{fmtTime(a.time)}</b> {a.patient} <span className="muted">· {a.service || 'Consultation'}</span> <Badge status={a.status} />
        </div>
      ))}
      {p.now && toMin(p.now) >= from && toMin(p.now) <= to && <div className="tl-now" style={{ top: y(toMin(p.now)) }}><span>Now</span></div>}
    </div>
  );
}
