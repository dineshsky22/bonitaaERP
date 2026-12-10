import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtDay, fmtDate, shiftDate } from '../format.js';
import { ErrorNote, Loading, PrintHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

export default function GoLive() {
  const plan = useApi('/golive');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState({ day: 1, title: '' });
  const act = async (fn) => { setError(''); try { await fn(); plan.reload(); } catch (e) { setError(e.message); } };
  if (!plan.data) return <Loading />;
  const p = plan.data;
  const daysToGo = Math.round((new Date(p.go_live) - new Date(p.today)) / 86400000);
  const pct = Math.round((p.done / p.total) * 100);

  return (
    <div className="stack">
      <PrintHeader title="ERP go-live plan" />
      <div className="golive-hero card">
        <div>
          <div className="muted small">Go-live (Wednesday)</div>
          <div className="golive-date">{fmtDay(p.go_live)}</div>
          <div className="small">{daysToGo > 0 ? `${daysToGo} days to go` : daysToGo === 0 ? 'Today is go-live day!' : `Live for ${-daysToGo} days`} · prep starts {fmtDate(p.start)} · review {fmtDate(p.review_dates[0])} / {fmtDate(p.review_dates[1])}</div>
        </div>
        <div className="golive-progress">
          <div className="stat-value">{pct}%</div>
          <div className="muted small">{p.done} of {p.total} tasks done</div>
          <div className="progress"><div style={{ width: `${pct}%` }} /></div>
        </div>
        <div className="row-gap no-print">
          <button className="btn btn-sm" onClick={() => act(() => api.put('/golive/date', { go_live: shiftDate(p.go_live, -7) }))}>← Week earlier</button>
          <button className="btn btn-sm" onClick={() => act(() => api.put('/golive/date', { go_live: shiftDate(p.go_live, 7) }))}>Week later →</button>
          <button className="btn btn-sm" onClick={() => window.print()}><Icon name="print" size={14} /> Print</button>
        </div>
      </div>
      <ErrorNote error={error} />
      <div className="golive">
        {p.days.map((d) => {
          const isToday = d.date === p.today;
          const done = d.tasks.length && d.tasks.every((t) => t.done);
          return (
            <section key={d.day} className={`card golive-day ${d.day === 10 ? 'gl-live' : ''} ${d.day === 11 ? 'gl-review' : ''} ${isToday ? 'gl-today' : ''} ${done ? 'gl-done' : ''}`}>
              <div className="gl-head">
                <span className="strong">{d.label}</span>
                <span className="muted small">{fmtDay(d.date)}{d.day === 11 && ` / ${fmtDay(p.review_dates[1]).split(',')[0]}`}</span>
              </div>
              <ul className="checklist">
                {d.tasks.map((t) => (
                  <li key={t.id}>
                    <label className="check">
                      <input type="checkbox" checked={!!t.done} onChange={(e) => act(() => api.put(`/golive/tasks/${t.id}`, { done: e.target.checked }))} />
                      <span className={t.done ? 'done-text' : ''}>{t.title}{t.owner && <span className="muted small"> · {t.owner}</span>}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <form className="card row-gap wrap no-print" onSubmit={(e) => { e.preventDefault(); act(() => api.post('/golive/tasks', adding)).then(() => setAdding({ ...adding, title: '' })); }}>
        <select value={adding.day} onChange={(e) => setAdding({ ...adding, day: Number(e.target.value) })} style={{ width: 'auto' }} aria-label="Day">
          {p.days.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
        </select>
        <input value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} placeholder="Add a task to the plan" required style={{ flex: 1, minWidth: 220 }} />
        <button className="btn btn-primary">Add</button>
      </form>
    </div>
  );
}
