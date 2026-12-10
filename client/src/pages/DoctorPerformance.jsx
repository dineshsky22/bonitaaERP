import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks.js';
import { qs } from '../api.js';
import { fmtDate, money0, todayStr } from '../format.js';
import { ErrorNote, Loading, Tabs } from '../components/ui.jsx';

const PARTS = [
  ['quality', 'Consultation quality', 'From the room microphone: explained treatment, aftercare and cost, took consent, answered questions, clarity, empathy'],
  ['time', 'Time with patient', 'Average consultation length against the 8–20 minute target'],
  ['reliability', 'Reliability', 'Completed vs booked appointments (no-shows and cancellations lower it)'],
  ['conversion', 'Conversion', 'Consultations followed by a paid treatment within 30 days'],
  ['follow_through', 'Task follow-through', 'Tasks assigned to the doctor done by the due date'],
];
const shift = (d, days) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + days); return x.toISOString().slice(0, 10); };
const band = (v) => (v === null ? '' : v >= 85 ? 'good' : v >= 70 ? 'ok' : 'low');

function ScoreRing({ value }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`score-ring score-${band(value)}`} viewBox="0 0 84 84" role="img" aria-label={`Score ${value ?? 'not available'} out of 100`}>
      <circle cx="42" cy="42" r={r} className="ring-bg" />
      {value !== null && <circle cx="42" cy="42" r={r} className="ring-fg" strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 42 42)" />}
      <text x="42" y="47" textAnchor="middle">{value ?? '—'}</text>
    </svg>
  );
}

function Meter({ label, value, hint }) {
  return (
    <div className="meter" title={hint}>
      <div className="meter-top"><span>{label}</span><b>{value === null ? '—' : `${value}`}</b></div>
      <div className="meter-track"><div className={`meter-fill meter-${band(value)}`} style={{ width: `${value ?? 0}%` }} /></div>
    </div>
  );
}

function DoctorCard({ d, weights }) {
  const peak = 100;
  return (
    <section className="card doc-perf">
      <div className="doc-perf-head">
        <ScoreRing value={d.score} />
        <div className="grow">
          <h3>{d.name}</h3>
          <div className="muted small">{d.specialization} · {d.consults_analysed} consultations analysed{d.demo ? ' (demo audio)' : ''}</div>
          <div className="small" style={{ marginTop: 6 }}>{d.appointments.completed} seen · {d.converted} went on to treatment · {money0(d.revenue_inr)} billed</div>
        </div>
      </div>

      <div className="doc-perf-grid">
        <div>
          <h4>Score breakdown</h4>
          {PARTS.map(([k, label, hint]) => <Meter key={k} label={`${label} · ${weights[k]}%`} value={d.parts[k]} hint={hint} />)}
        </div>
        <div>
          <h4>Heard in consultations</h4>
          <Meter label="Explained the treatment" value={d.checklist.treatment} />
          <Meter label="Explained aftercare" value={d.checklist.aftercare} />
          <Meter label="Explained the cost" value={d.checklist.cost} />
          <Meter label="Took consent" value={d.checklist.consent} />
          <Meter label="Patient questions answered" value={d.questions_answered_pct} />
          <div className="doc-facts small">
            <div><span className="muted">Average consultation</span><b>{d.avg_consult_min ?? '—'} min</b></div>
            <div><span className="muted">Clarity / empathy</span><b>{d.clarity ?? '—'} / {d.empathy ?? '—'}</b></div>
            <div>
              <span className="muted">Talk time</span>
              {d.doctor_talk_pct !== null ? (
                <span className="talk-bar" title={`Doctor ${d.doctor_talk_pct}% · patient ${100 - d.doctor_talk_pct}%`}>
                  <i style={{ width: `${d.doctor_talk_pct}%` }} />
                  <em>Doctor {d.doctor_talk_pct}% · patient {100 - d.doctor_talk_pct}%</em>
                </span>
              ) : <b>—</b>}
            </div>
          </div>
        </div>
      </div>

      <div className="doc-perf-grid">
        <div>
          <h4>Consultation quality by week</h4>
          <div className="mini-bars" role="img" aria-label={`Weekly consultation quality: ${d.weeks.map((w) => w.quality ?? 'no data').join(', ')}`}>
            {d.weeks.map((w) => (
              <div key={w.week_ending} className="mini-col" title={`Week to ${fmtDate(w.week_ending)}: ${w.quality ?? 'no consultations'}${w.consults ? ` (${w.consults} consultations)` : ''}`}>
                <div className="mini-track"><div className={`mini-bar meter-${band(w.quality)}`} style={{ height: `${((w.quality ?? 0) / peak) * 100}%` }} /></div>
                <span>{w.quality ?? '–'}</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h4>To discuss</h4>
          {d.flags.length ? <ul className="flag-list">{d.flags.map((f) => <li key={f}>{f}</li>)}</ul> : <p className="good-text small">Nothing to flag in this period.</p>}
        </div>
      </div>

      {d.recent.length > 0 && (
        <details className="recent-consults">
          <summary className="small strong">Latest consultation notes ({d.recent.length})</summary>
          <ul className="list">
            {d.recent.map((c, i) => (
              <li key={i} className="list-row small"><span className={`chip-q meter-${band(c.quality)}`}>{c.quality}</span>
                <div className="grow"><span className="muted">{fmtDate(c.date)} · {c.minutes} min</span><div>{c.summary}</div></div></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export default function DoctorPerformance() {
  const [range, setRange] = useState('30');
  const to = todayStr();
  const perf = useApi(`/reports/doctor-performance${qs({ from: shift(to, -(Number(range) - 1)), to })}`);
  if (perf.error) return <ErrorNote error={perf.error} />;
  if (!perf.data) return <Loading />;
  const p = perf.data;
  const demo = p.doctors.some((d) => d.demo);
  return (
    <div className="stack">
      <div className="toolbar">
        <div>
          <h2 className="page-title">Doctor performance</h2>
          <p className="muted">Consultation-room audio (CCTV microphone) and ERP data, {fmtDate(p.from)} – {fmtDate(p.to)}.</p>
        </div>
        <Tabs value={range} onChange={setRange} tabs={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />
      </div>
      {demo && <div className="alert-warn small"><b>Demo audio:</b> consultation scores are generated for the demo. When the CCTV AI box is connected it sends one summary per consultation to <code className="code">POST /api/integrations/cctv/consult-audio</code> and these become real.</div>}
      <div className="doc-perf-list">
        {p.doctors.map((d) => <DoctorCard key={d.id} d={d} weights={p.weights} />)}
      </div>
      <p className="small muted">Only scores and a one-line summary are kept, never the recording or transcript. Show a notice in each consultation room while the microphone is on; switch a room's microphone off in <Link className="link" to="/doctors">Doctors</Link> or CCTV settings. Use these numbers to coach, alongside patient feedback, not as the only measure.</p>
    </div>
  );
}
