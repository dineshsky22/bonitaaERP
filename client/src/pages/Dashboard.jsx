import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { money, money0, fmtDate, fmtTime, fmtMins, ago } from '../format.js';
import { Badge, Empty, ErrorNote, HBars, Stat } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

const ALERT_ICON = { cctv: 'cctv', follow_up: 'phone', low_stock: 'barcode', product_check: 'barcode', machine_idle: 'machine', missed_call: 'phone', hr: 'users', doctor_overdue: 'doctor' };
const ALERT_TYPE = { cctv: 'CCTV / AI', follow_up: 'Follow-up', low_stock: 'Low stock', product_check: 'Product check', machine_idle: 'Machine idle', missed_call: 'Missed call', hr: 'HR', doctor_overdue: 'Doctor overdue' };
const SEV_RANK = { high: 0, medium: 1, low: 2 };

/** Open alerts, with repeats of the same alert folded into one row ("×4"), most serious first. */
function OwnerAlerts() {
  const alerts = useApi('/alerts?status=open', { interval: 30000 });
  const groups = [];
  for (const a of alerts.data || []) {
    const g = groups.find((x) => x.title === a.title);
    if (g) g.count += 1; else groups.push({ ...a, count: 1 }); // list arrives newest first, so the first one is the latest
  }
  // A doctor running behind always comes first, so it is never pushed out by other alerts.
  const rank = (a) => (a.type === 'doctor_overdue' ? -1 : SEV_RANK[a.severity] ?? 3);
  groups.sort((x, y) => rank(x) - rank(y));
  const list = groups.slice(0, 5);
  const total = alerts.data?.length || 0;
  return (
    <section className="card">
      <div className="card-head">
        <h3>Needs your attention {total > 0 && <span className="attn-total">{total > 99 ? '99+' : total}</span>}</h3>
        <Link to="/alerts" className="link">All alerts</Link>
      </div>
      {!alerts.data ? <div className="muted small">Loading…</div> : list.length === 0 ? <Empty>No open alerts. All good.</Empty> : (
        <ul className="attn-list">
          {list.map((a) => (
            <li key={a.id}>
              <Link to={a.link || '/alerts'} className={`attn-row sev-${a.severity}`}>
                <span className="attn-icon" aria-hidden="true"><Icon name={ALERT_ICON[a.type] || 'bell'} size={17} /></span>
                <span className="attn-body">
                  <span className="attn-title">{a.title}</span>
                  <span className="attn-meta">
                    <span className={`alert-sev sev-${a.severity}`}>{a.severity}</span>
                    <span>{ALERT_TYPE[a.type] || a.type}</span>
                    <span>·</span>
                    <span>{ago(a.created_at)}</span>
                  </span>
                </span>
                {a.count > 1 && <span className="attn-count" title={`${a.count} times`}>×{a.count}</span>}
                <span className="attn-go" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Single-hue column chart with recessive gridlines, hover tooltip and a screen-reader table. */
function RevenueChart({ data }) {
  const peak = Math.max(...data.map((d) => d.amount), 1);
  const step = 10 ** Math.floor(Math.log10(peak));
  const top = Math.ceil(peak / step) * step;
  const [hover, setHover] = useState(null);
  const total = data.reduce((s, d) => s + d.amount, 0);
  return (
    <div>
      <div className="chart-head"><span className="chart-total">{money0(total)}</span><span className="muted small"> collected in 7 days</span></div>
      <div className="bar-chart" role="img" aria-label={`Payments collected over the last 7 days, ${money0(total)} in total`}>
        <div className="grid-lines" aria-hidden="true">
          {[1, 0.5, 0].map((f) => <div key={f} className="grid-line"><span>{f ? money0(top * f) : '₹0'}</span></div>)}
        </div>
        <div className="bars">
          {data.map((d, i) => {
            const day = new Date(d.day + 'T00:00:00');
            const isToday = i === data.length - 1;
            return (
              <div key={d.day} className="bar-col" tabIndex={0}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                {hover === i && <div className="bar-tip"><strong>{money(d.amount)}</strong><span>{fmtDate(d.day)}</span></div>}
                <div className="bar-track">
                  <div className={`bar ${hover === i ? 'bar-hover' : ''} ${isToday ? 'bar-today' : ''}`} style={{ height: `${(d.amount / top) * 100}%` }} />
                </div>
                <div className={`bar-label ${isToday ? 'strong' : ''}`}>{isToday ? 'Today' : day.toLocaleDateString('en-IN', { weekday: 'short' })}</div>
              </div>
            );
          })}
        </div>
        <table className="sr-only">
          <caption>Payments collected per day</caption>
          <tbody>{data.map((d) => <tr key={d.day}><td>{d.day}</td><td>{money(d.amount)}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function LeadPipeline() {
  const stats = useApi('/leads/stats');
  if (!stats.data) return <section className="card"><h3>Lead pipeline</h3><div className="muted small">Loading…</div></section>;
  const b = stats.data.byStatus;
  const open = b.new + b.contacted + b.visited;
  const closed = b.converted + b.lost;
  const rate = closed ? Math.round((b.converted / closed) * 100) : 0;
  return (
    <section className="card">
      <div className="card-head"><h3>Lead pipeline</h3><Link to="/leads" className="link">Open CRM</Link></div>
      <div className="chart-head"><span className="chart-total">{rate}%</span><span className="muted small"> of closed leads converted · {open} still open</span></div>
      <HBars rows={[
        { key: 'new', label: 'New', value: b.new },
        { key: 'contacted', label: 'Contacted', value: b.contacted },
        { key: 'visited', label: 'Visited clinic', value: b.visited },
        { key: 'converted', label: 'Converted', value: b.converted },
        { key: 'lost', label: 'Lost', value: b.lost },
      ]} />
    </section>
  );
}

export default function Dashboard() {
  const { user, has, roleLabel } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorNote error={error} />;
  if (!data) return <div className="muted">Loading…</div>;
  const s = data.stats;
  const seesMoney = has('billing');
  const manager = has('alerts');
  const front = has('walkins');
  const sales = has('leads');
  const firstName = user.name.replace(/^Dr\.\s*/, '').split(' ')[0];

  const headline = [
    { label: user.role === 'doctor' ? 'My patients today' : 'Patients today', value: s.appointments_today },
    seesMoney ? { label: 'Collected today', value: money0(s.revenue_today) } : { label: 'Still waiting', value: s.appointments_pending_today },
    manager ? { label: 'Open alerts', value: s.open_alerts } : front ? { label: 'Follow-ups due', value: s.follow_ups_due } : { label: 'Low-stock items', value: s.low_stock },
  ];

  return (
    <div className="stack">
      <section className="hero">
        <div className="hero-text">
          <h2 className="hero-title">Hi, {user.role === 'doctor' ? `Dr. ${firstName}` : firstName}</h2>
          <div className="hero-date">{new Date(data.today + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</div>
          <p className="hero-sub">{user.title || roleLabel(user.role)} · here’s how the clinic looks today.</p>
          <div className="hero-actions">
            {front && <Link to="/walk-ins" className="btn btn-gold"><Icon name="walk" size={16} /> New walk-in</Link>}
            {has('appointments') && <Link to="/appointments" className="btn btn-ghost"><Icon name="calendar" size={16} /> Appointments</Link>}
            {has('assistant') && <Link to="/assistant" className="btn btn-ghost"><Icon name="sparkle" size={16} /> Bonitaa AI</Link>}
            {!front && has('tasks') && <Link to="/tasks" className="btn btn-gold"><Icon name="task" size={16} /> My tasks</Link>}
            {!front && has('machines') && <Link to="/machines" className="btn btn-ghost"><Icon name="machine" size={16} /> Machines</Link>}
          </div>
        </div>
        <div className="hero-figures">
          {headline.map((h) => (
            <div key={h.label} className="hero-figure"><div className="hero-value">{h.value}</div><div className="hero-label">{h.label}</div></div>
          ))}
        </div>
      </section>

      <div className="stats-grid">
        <Stat icon="calendar" label={user.role === 'doctor' ? 'My appointments today' : 'Appointments today'} value={s.appointments_today}
          sub={`${s.appointments_pending_today} still waiting`} to="/appointments" />
        <Stat icon="patients" label="Total patients" value={s.patients_total} sub={`${s.patients_new_month} new this month`} to="/patients" />
        {seesMoney && <Stat icon="billing" label="Collected this month" value={money0(s.revenue_month)} sub={`${money0(s.revenue_today)} today`} to="/billing" tone="good" />}
        {seesMoney && <Stat icon="billing" label="Outstanding dues" value={money0(s.outstanding)} sub="Unpaid and partial invoices" to="/billing" />}
        <Stat icon="barcode" label="Low-stock items" value={s.low_stock} sub="At or below reorder level" to="/inventory" tone={s.low_stock ? 'warn' : undefined} />
      </div>

      {(sales || has('team_attendance') || manager || has('cctv')) && (
        <div className="stats-grid stats-grid-sm">
          {sales && <Stat icon="funnel" label="New leads today" value={s.leads_new_today} sub={`${s.walk_ins_today} walk-ins`} to="/leads" />}
          {front && <Stat icon="walk" label="Follow-ups due" value={s.follow_ups_due} sub="Walk-ins first" to="/walk-ins" tone={s.follow_ups_due ? 'warn' : undefined} />}
          {has('calls') && <Stat icon="phone" label="Missed calls" value={s.missed_calls} sub="To call back" to="/calls" tone={s.missed_calls ? 'crit' : undefined} />}
          {has('team_attendance') && <Stat icon="clock" label="Staff present" value={`${s.staff_present}/${s.staff_total}`} to="/hr/attendance" />}
          {has('machines') && manager && <Stat icon="machine" label="Machine time" value={fmtMins(s.machine_minutes_today)} sub={`${s.machines_running} running now`} to="/machines" />}
          {has('cctv') && <Stat icon="cctv" label="CCTV flags" value={s.cctv_today} sub="Today" to="/cctv" tone={s.cctv_today ? 'warn' : undefined} />}
        </div>
      )}

      {(seesMoney || sales) && (
        <div className={seesMoney && sales ? 'grid-2' : ''}>
          {seesMoney && (
            <section className="card">
              <div className="card-head"><h3>Payments collected</h3><Link to="/billing" className="link">Billing</Link></div>
              <RevenueChart data={data.revenue_7_days} />
            </section>
          )}
          {sales && <LeadPipeline />}
        </div>
      )}

      {/* Two independent columns, so a tall card on one side leaves no gap on the other. */}
      <div className="grid-2">
        <div className="stack">
          {manager && <OwnerAlerts />}
          <section className="card">
            <div className="card-head">
              <h3>Today’s schedule</h3>
              <Link to="/appointments" className="link">View all</Link>
            </div>
            {data.appointments_today.length === 0 ? (
              <Empty>No appointments today.</Empty>
            ) : (
              <ul className="list">
                {data.appointments_today.map((a) => (
                  <li key={a.id} className="list-row">
                    <div className="time">{fmtTime(a.time)}</div>
                    <div className="grow">
                      <Link to={`/patients/${a.patient_id}`} className="strong">{a.patient_name}</Link>
                      <div className="muted small">{a.service_name || 'Consultation'} · {a.doctor_name}</div>
                    </div>
                    <Badge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="stack">
          {has('assistant') && <section className="card ask-card">
            <div className="row-gap"><span className="ai-mark"><Icon name="sparkle" size={18} /></span><h3>Ask Bonitaa AI about the business</h3></div>
            <p className="muted small">Ask in plain English and get answers from live ERP data in seconds.</p>
            <div className="ask-examples">
              {['Summarise today for me', 'Which leads are overdue?', 'How much did we collect today?', 'Which machine was idle this week?'].map((q) => (
                <Link key={q} to="/assistant" className="chip">{q}</Link>
              ))}
            </div>
          </section>}
          <StockCard data={data} />
        </div>
      </div>
    </div>
  );
}

function StockCard({ data }) {
  return (
    <section className="card">
      <div className="card-head">
        <h3>Stock alerts</h3>
        <Link to="/inventory" className="link">Open inventory</Link>
      </div>
      {data.low_stock.length === 0 && data.expiring.length === 0 ? (
        <Empty>Stock levels look healthy.</Empty>
      ) : (
        <ul className="list">
          {data.low_stock.map((m) => (
            <li key={`l${m.id}`} className="list-row">
              <span className="dot dot-warn" aria-hidden="true" />
              <div className="grow"><span className="strong">{m.name}</span>
                <div className="muted small">Low stock: {m.stock} {m.unit} left (reorder at {m.reorder_level})</div></div>
            </li>
          ))}
          {data.expiring.map((m) => (
            <li key={`e${m.id}`} className="list-row">
              <span className="dot dot-crit" aria-hidden="true" />
              <div className="grow"><span className="strong">{m.name}</span>
                <div className="muted small">Expires {fmtDate(m.expiry_date)} · {m.stock} in stock</div></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
