import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { money0 } from '../format.js';
import { ErrorNote, Loading, Stat, Tabs } from '../components/ui.jsx';

const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
const lakh = (n) => (n >= 100000 ? `₹${(n / 100000).toFixed(n >= 1000000 ? 1 : 2)} L` : money0(n));

/** Stacked columns: actual collections (solid) with the projected part on top (lighter, hatched). */
function ProjectionChart({ rows }) {
  const [hover, setHover] = useState(null);
  const peak = Math.max(...rows.map((r) => r.total), 1);
  const step = 10 ** Math.floor(Math.log10(peak));
  const top = Math.ceil(peak / step) * step;
  return (
    <div>
      <div className="legend" aria-hidden="true">
        <span><i className="sw sw-actual" /> Actual collections</span>
        <span><i className="sw sw-proj" /> Projected</span>
      </div>
      <div className="bar-chart proj-chart" role="img" aria-label="Actual and projected revenue per period. Exact figures are in the table below.">
        <div className="grid-lines" aria-hidden="true">
          {[1, 0.5, 0].map((f) => <div key={f} className="grid-line"><span>{f ? lakh(top * f) : '₹0'}</span></div>)}
        </div>
        <div className="bars">
          {rows.map((r, i) => (
            <div key={r.key} className="bar-col" tabIndex={0}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              {hover === i && (
                <div className="bar-tip">
                  <strong>{r.label}</strong>
                  {r.actual > 0 && <span>Actual {money0(r.actual)}{r.demo ? ' (demo)' : ''}</span>}
                  {r.projected > 0 && <span>Projected {money0(r.projected)}</span>}
                  <span>Total {money0(r.total)} · {pct(r.yoy)} vs last year</span>
                </div>
              )}
              <div className="bar-track">
                <div className="bar-stack" style={{ height: `${(r.total / top) * 100}%` }}>
                  {r.projected > 0 && <div className={`seg-proj ${hover === i ? 'hl' : ''}`} style={{ flexGrow: r.projected }} />}
                  {r.actual > 0 && <div className={`seg-actual ${r.demo ? 'demo' : ''} ${hover === i ? 'hl' : ''}`} style={{ flexGrow: r.actual }} />}
                </div>
              </div>
              <div className={`bar-label ${r.status === 'current' ? 'strong' : ''}`}>{r.label.startsWith('Q')
                ? <><span>{r.label.split(' ')[0]}</span><span className="lbl-sub">{r.label.split(' ')[1]}</span></>
                : r.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Projections() {
  const [view, setView] = useState('quarters');
  const [adjust, setAdjust] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      api.get(`/reports/projections?adjust=${adjust}`).then(setData).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [adjust]);

  if (!data) return error ? <ErrorNote error={error} /> : <Loading />;
  const rows = data[view];
  const fy = data.years.find((y) => y.status === 'current');
  const nextQ = data.quarters.find((q) => q.status === 'future');
  const curQ = data.quarters.find((q) => q.status === 'current');

  return (
    <div className="stack">
      <div>
        <h2 className="page-title">Revenue projections</h2>
        <p className="muted">Collections by quarter and financial year (April–March): actual so far and what to expect next.</p>
      </div>

      {data.demo_months > 0 && (
        <div className="alert-warn small">
          <b>Demo history:</b> the ERP has {data.real_months} month{data.real_months === 1 ? '' : 's'} of real billing, so {data.demo_months} earlier months use demo figures
          (marked “demo”). Real months replace them automatically as billing builds up. Past sales from the old billing software can also be loaded.
        </div>
      )}

      <div className="stats-grid">
        <Stat label={`${fy.label} expected`} value={lakh(fy.total)} sub={`${lakh(fy.actual)} collected so far`} icon="billing" />
        {curQ && <Stat label={`This quarter (${curQ.label})`} value={lakh(curQ.total)} sub={`${pct(curQ.yoy)} vs same quarter last year`} icon="calendar" />}
        {nextQ && <Stat label={`Next quarter (${nextQ.label})`} value={lakh(nextQ.total)} sub={`${pct(nextQ.yoy)} vs last year`} icon="trend" />}
        <Stat label="Pending dues" value={lakh(data.outstanding.amount)} sub={`${data.outstanding.invoices} unpaid or part-paid bills`} to="/billing" icon="billing" tone={data.outstanding.amount > 0 ? 'warn' : undefined} />
      </div>

      <section className="card">
        <div className="card-head wrap">
          <Tabs value={view} onChange={setView} tabs={[{ value: 'quarters', label: 'Quarterly' }, { value: 'years', label: 'Yearly' }]} />
          <label className="scenario">
            <span className="small muted">What-if growth</span>
            <input type="range" min="-20" max="30" step="5" value={adjust} onChange={(e) => setAdjust(Number(e.target.value))} aria-label="What-if growth adjustment" />
            <b className="small">{adjust > 0 ? '+' : ''}{adjust}%</b>
          </label>
        </div>
        <ProjectionChart rows={rows} />
        <p className="small muted">{data.method} {adjust !== 0 && `Projected figures include your ${adjust > 0 ? '+' : ''}${adjust}% what-if adjustment.`}</p>
      </section>

      <section className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{view === 'quarters' ? 'Quarter' : 'Financial year'}</th><th className="right">Actual</th><th className="right">Projected</th><th className="right">Total</th><th className="right">vs last year</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.status === 'current' ? 'row-current' : ''}>
                  <td className="strong">{r.label}</td>
                  <td className="right">{r.actual ? money0(r.actual) : '—'}{r.demo && <span className="muted small"> demo</span>}</td>
                  <td className="right">{r.projected ? money0(r.projected) : '—'}</td>
                  <td className="right strong">{money0(r.total)}</td>
                  <td className={`right ${r.yoy > 0 ? 'good-text' : r.yoy < 0 ? 'crit-text' : ''}`}>{pct(r.yoy)}</td>
                  <td>{r.status === 'past' ? 'Done' : r.status === 'current' ? 'In progress' : 'Projected'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="small muted">Projections are a guide, not a promise. Collections, not billed amounts, are counted; pending dues are shown separately. <Link className="link" to="/billing">Open billing</Link></p>
    </div>
  );
}
