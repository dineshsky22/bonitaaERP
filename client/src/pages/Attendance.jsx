import { useState } from 'react';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { DEPT_LABEL, fmtDate, fmtMins, fmtTime, todayStr } from '../format.js';
import { Badge, Empty, ErrorNote, Field, Loading, Modal, Stat, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { GEO_LABEL, fmtDist } from '../geo.js';
import Select from '../components/Select.jsx';

export function GeoTag({ status, distance, prefix }) {
  if (!status) return <span className="muted small">—</span>;
  return (
    <span className={`geo-tag geo-${status}`} title={distance != null ? `${fmtDist(distance)} from the clinic` : 'Location was not shared'}>
      <Icon name="pin" size={13} />{prefix && <span className="geo-prefix">{prefix}</span>}{GEO_LABEL[status]}{distance != null && status !== 'inside' ? ` · ${fmtDist(distance)}` : ''}
    </span>
  );
}

/** Radar-style view of today's check-in positions around the clinic, drawn to scale up to the edge. */
function GeofenceMap({ rows, fence, date }) {
  const [hover, setHover] = useState(null);
  const R = 92; // px for the fence radius
  const EDGE = 146;
  const k = R / fence.radius_m;
  const cos = Math.cos((fence.lat * Math.PI) / 180);
  const pts = rows.filter((r) => r.lat != null).map((r) => {
    const dy = -(r.lat - fence.lat) * 111320 * k;
    const dx = (r.lng - fence.lng) * 111320 * cos * k;
    const len = Math.hypot(dx, dy) || 1;
    const far = len > EDGE - 6;
    const s = far ? (EDGE - 6) / len : 1;
    return { ...r, x: dx * s, y: dy * s, far };
  });
  const by = (st) => rows.filter((r) => r.geo_status === st);
  const outside = by('outside');
  const h = hover != null ? pts.find((p) => p.id === hover) : null;
  return (
    <section className="card geo-card">
      <div className="card-head"><h3>GPS check-in · {fence.radius_m} m around the clinic · {fmtDate(date)}</h3><span className="muted small">{fence.mode === 'block' ? 'Outside check-ins are blocked' : 'Outside check-ins are flagged'}</span></div>
      <div className="geo-layout">
        <div className="geo-map-wrap">
          <svg className="geo-map" viewBox="-160 -160 320 320" role="img" aria-label={`Check-in positions today: ${by('inside').length} at the clinic, ${outside.length} outside, ${by('field').length} field staff`}>
            <circle r={EDGE} className="geo-edge" />
            <circle r={R * 1.5} className="geo-ring" />
            <circle r={R} className="geo-fence" />
            <circle r={R / 2} className="geo-ring" />
            <line x1={-EDGE} x2={EDGE} y1="0" y2="0" className="geo-axis" /><line y1={-EDGE} y2={EDGE} x1="0" x2="0" className="geo-axis" />
            <text y={-EDGE + 12} className="geo-n">N</text>
            <text x={R + 4} y="-4" className="geo-scale">{fence.radius_m} m</text>
            <g className="geo-clinic"><circle r="7" /><text y="22">Clinic</text></g>
            {pts.map((p) => (
              <g key={p.id} transform={`translate(${p.x},${p.y})`} className={`geo-dot geo-dot-${p.geo_status} ${hover === p.id ? 'on' : ''}`}
                tabIndex={0} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}>
                <circle r="12" className="geo-hit" />
                <circle r="5.5" />
                {p.far && <text y="-9" className="geo-far">{fmtDist(p.distance_m)}</text>}
              </g>
            ))}
          </svg>
          <div className="geo-tip" aria-live="polite">
            {h ? <><b>{h.name}</b> · in {fmtTime(h.check_in)} · <GeoTag status={h.geo_status} distance={h.distance_m} /></> : <span className="muted">Hover a dot to see who it is.</span>}
          </div>
        </div>
        <div className="geo-side">
          <div className="geo-counts">
            <div><span className="geo-key geo-inside" />At clinic<b>{by('inside').length}</b></div>
            <div><span className="geo-key geo-outside" />Outside<b>{outside.length}</b></div>
            <div><span className="geo-key geo-field" />Field staff<b>{by('field').length}</b></div>
            <div><span className="geo-key geo-unknown" />No GPS<b>{by('unknown').length}</b></div>
          </div>
          {outside.length > 0 ? (
            <ul className="list geo-out">
              {outside.map((r) => <li key={r.id} className="list-row"><span className="sev sev-medium" aria-hidden="true" /><div className="grow"><span className="strong">{r.name}</span><div className="muted small">Checked in {fmtTime(r.check_in)}, {fmtDist(r.distance_m)} away</div></div></li>)}
            </ul>
          ) : <p className="muted small">{rows.some((r) => r.check_in) ? 'Everyone checked in from inside the clinic.' : 'Nobody has checked in yet on this day.'}</p>}
          <p className="muted small">The owner gets an alert when someone checks in or out outside {fence.radius_m} m. Change the location, radius and field staff in Settings → GPS check-in.</p>
        </div>
      </div>
    </section>
  );
}

function LeaveForm({ onClose, onSaved, balance }) {
  const [form, setForm] = useState({ type: 'casual', from_date: todayStr(), to_date: todayStr(), reason: '' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post('/hr/leaves', form); onSaved(); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="Apply for leave" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Type" full>
          <Select {...bind('type')}>
            <option value="casual">Casual ({balance?.casual?.left ?? '–'} left)</option>
            <option value="sick">Sick ({balance?.sick?.left ?? '–'} left)</option>
            <option value="lop">Loss of pay (LOP)</option>
          </Select>
        </Field>
        <Field label="From"><input type="date" {...bind('from_date')} required /></Field>
        <Field label="To"><input type="date" {...bind('to_date')} min={form.from_date} required /></Field>
        <Field label="Reason" full><input {...bind('reason')} /></Field>
        <div className="field-full small muted">Applying in advance matters: a day applied as LOP is deducted 1×, an absence without applying is deducted 2×.</div>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Apply</button></div>
      </form>
    </Modal>
  );
}

function ManualEntry({ onClose, onSaved }) {
  const staff = useApi('/users/directory');
  const [form, setForm] = useState({ user_id: '', date: todayStr(), check_in: '10:00', check_out: '19:00' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post('/hr/attendance/manual', form); onSaved(); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="Manual attendance entry" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Staff member" full>
          <Select {...bind('user_id')} required><option value="">Select</option>{staff.data?.filter((u) => u.role !== 'owner').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        </Field>
        <Field label="Date"><input type="date" {...bind('date')} max={todayStr()} /></Field>
        <div />
        <Field label="Check in"><input type="time" {...bind('check_in')} required /></Field>
        <Field label="Check out"><input type="time" {...bind('check_out')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  );
}

/** Live GPS for one person's day: a strip from check-in to now (green = at the clinic, red = GPS lost). */
function GpsTimeline({ row, onClose, onChanged }) {
  const tl = useApi(`/hr/attendance/${row.attendance_id}/timeline`);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const excuse = async (yes) => {
    setError('');
    try { await api.put(`/hr/attendance/${row.attendance_id}/gps-excuse`, { excuse: yes, note }); onChanged(); onClose(); } catch (e) { setError(e.message); }
  };
  const segs = tl.data?.segments || [];
  const toM = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const start = segs.length ? toM(segs[0].from) : 0;
  const end = segs.length ? toM(segs[segs.length - 1].to) : 1;
  const span = Math.max(end - start, 1);
  const lost = segs.filter((s) => s.kind === 'lost');
  return (
    <Modal title={`Live GPS · ${row.name}`} onClose={onClose}>
      {!tl.data ? <Loading /> : (
        <div className="stack-sm">
          <div className="small">Checked in {fmtTime(row.check_in)}{row.check_out ? `, out ${fmtTime(row.check_out)}` : ', still working'} · last ping {row.last_ping_at ? fmtTime(row.last_ping_at.slice(11, 16)) : 'none'}</div>
          <div className="gps-strip" role="img" aria-label={`At the clinic except ${tl.data.lost_minutes} minutes with GPS lost`}>
            {segs.map((s, i) => <span key={i} className={`gps-seg gps-${s.kind}`} style={{ width: `${((toM(s.to) - toM(s.from)) / span) * 100}%` }} title={`${s.from}–${s.to} ${s.kind === 'ok' ? 'at the clinic' : s.reason}`} />)}
          </div>
          <div className="gps-axis small muted"><span>{segs[0]?.from}</span><span>{segs[segs.length - 1]?.to}</span></div>
          <div className="legend"><span><i className="sw gps-ok" /> At the clinic</span><span><i className="sw gps-lost" /> GPS lost (off, no signal or outside)</span></div>
          {lost.length ? (
            <ul className="list">
              {lost.map((s, i) => <li key={i} className="list-row"><span className="sev sev-high" aria-hidden="true" /><div className="grow"><b>{s.from}–{s.to}</b> · {s.minutes} min counted<div className="muted small">{s.reason}</div></div></li>)}
            </ul>
          ) : <p className="good-text small">No GPS gaps today.</p>}
          <div className="small">GPS lost today: <b>{tl.data.lost_minutes} min</b> (limit {tl.data.limit_min} min).</div>
          {row.gps_leave ? (
            <div className="alert-warn small">Marked as <b>Leave (GPS)</b>: counted as loss of pay unless you excuse it.
              <div className="row-gap wrap" style={{ marginTop: 8 }}>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason, e.g. phone battery died" style={{ flex: 1 }} />
                <button className="btn btn-sm btn-primary" onClick={() => excuse(true)}>Excuse</button>
              </div>
            </div>
          ) : row.gps_excused_by ? (
            <div className="small">Excused{row.gps_note ? `: ${row.gps_note}` : ''}. <button className="link" onClick={() => excuse(false)}>Undo</button></div>
          ) : null}
          <ErrorNote error={error} />
        </div>
      )}
    </Modal>
  );
}

function LiveGps({ r, onOpen }) {
  if (!r.check_in) return '—';
  if (!r.tracked) return <span className="muted small" title="Checked in from a desk computer, not the app">Not tracked</span>;
  const cls = r.gps_leave ? 'crit' : r.gps_lost_minutes > 0 ? 'warn' : 'good';
  return (
    <button className={`gps-chip gps-chip-${cls}`} onClick={onOpen}>
      {r.gps_leave ? `Leave · lost ${r.gps_lost_minutes}m` : r.gps_lost_minutes > 0 ? `Lost ${r.gps_lost_minutes}m` : r.check_out ? 'Tracked' : 'Live'}
      {!r.check_out && r.last_ping_at && <span className="muted"> · {fmtTime(r.last_ping_at.slice(11, 16))}</span>}
    </button>
  );
}

function TodayBoard() {
  const [manual, setManual] = useState(false);
  const [timeline, setTimeline] = useState(null);
  const [day, setDay] = useState(todayStr());
  const board = useApi(`/hr/attendance/today${qs({ date: day })}`, { interval: 60000 });
  const fence = useApi('/hr/geofence');
  if (!board.data) return <Loading />;
  const rows = board.data.rows;
  const count = (s) => rows.filter((r) => r.status === s).length;
  const depts = [...new Set(rows.map((r) => r.department))];
  return (
    <div className="stack">
      <div className="stats-grid">
        <Stat label="Present" value={count('present') + count('late')} sub={`of ${rows.length} staff`} tone="good" />
        <Stat label="Late" value={count('late')} tone={count('late') ? 'warn' : undefined} />
        <Stat label="On leave" value={count('on_leave')} />
        {count('gps_leave') > 0 && <Stat label="Leave (GPS lost)" value={count('gps_leave')} tone="crit" sub="Click the row's Live GPS to review" />}
        <Stat label={day === todayStr() ? "Not in yet" : "Absent"} value={count('absent')} tone={count('absent') ? 'crit' : undefined} />
      </div>
      <div className="toolbar"><span className="row-gap small"><input type="date" value={day} max={todayStr()} onChange={(e) => setDay(e.target.value || todayStr())} aria-label="Day" style={{ width: 'auto' }} /><span className="muted">{day === todayStr() ? 'Today. Refreshes every minute.' : fmtDate(board.data.date)}</span></span><button className="btn btn-sm" onClick={() => setManual(true)}>Manual entry</button></div>
      {fence.data && <GeofenceMap rows={rows} fence={fence.data} date={board.data.date} />}
      {depts.map((d) => (
        <section key={d} className="card flush">
          <div className="pad"><h3>{DEPT_LABEL[d] || d || 'Other'}</h3></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Shift</th><th>Status</th><th>In</th><th>Out</th><th>Location</th><th>Live GPS</th><th>Worked</th><th>OT</th></tr></thead>
              <tbody>
                {rows.filter((r) => r.department === d).map((r) => (
                  <tr key={r.id}>
                    <td><div className="strong">{r.name}</div><div className="muted small">{r.title}</div></td>
                    <td className="nowrap small">{fmtTime(r.shift_start)}–{fmtTime(r.shift_end)}</td>
                    <td><Badge status={r.status} />{r.late_minutes > 0 && <span className="muted small"> {r.late_minutes}m</span>}{r.leave_type && <span className="muted small"> {r.leave_type}</span>}</td>
                    <td>{r.check_in ? fmtTime(r.check_in) : '—'}</td>
                    <td>{r.check_out ? fmtTime(r.check_out) : r.check_in ? <span className="muted small">working</span> : '—'}</td>
                    <td><div className="geo-cell"><GeoTag status={r.geo_status} distance={r.distance_m} prefix={r.out_geo_status ? 'In' : ''} />{r.out_geo_status && <GeoTag status={r.out_geo_status} distance={r.out_distance_m} prefix="Out" />}</div></td>
                    <td><LiveGps r={r} onOpen={() => setTimeline(r)} /></td>
                    <td>{r.worked_minutes ? fmtMins(r.worked_minutes) : '—'}</td>
                    <td>{r.ot_minutes ? <>{fmtMins(r.ot_minutes)} <Badge status={r.ot_status} /></> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {manual && <ManualEntry onClose={() => setManual(false)} onSaved={board.reload} />}
      {timeline && <GpsTimeline row={timeline} onClose={() => setTimeline(null)} onChanged={board.reload} />}
    </div>
  );
}

function Leaves({ manager }) {
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const lv = useApi(`/hr/leaves${qs({ scope: manager ? '' : 'mine' })}`);
  const decide = async (id, status) => {
    setError('');
    try { await api.put(`/hr/leaves/${id}`, { status }); lv.reload(); } catch (e) { setError(e.message); }
  };
  if (!lv.data) return <Loading />;
  return (
    <div className="stack">
      <div className="toolbar">
        <div className="row-gap wrap">
          {Object.entries(lv.data.balance).map(([t, b]) => (
            <span key={t} className="chip-static">My {t}: <b>{b.left}</b> / {b.quota} left</span>
          ))}
        </div>
        <button className="btn btn-primary" onClick={() => setApplying(true)}><Icon name="plus" size={18} /> Apply for leave</button>
      </div>
      <ErrorNote error={error} />
      <section className="card flush">
        {lv.data.leaves.length === 0 ? <Empty>No leave requests.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr>{manager && <th>Staff</th>}<th>Type</th><th>Dates</th><th className="num">Days</th><th>Reason</th><th>Status</th>{manager && <th />}</tr></thead>
              <tbody>
                {lv.data.leaves.map((l) => (
                  <tr key={l.id}>
                    {manager && <td className="strong">{l.name}</td>}
                    <td>{l.type === 'lop' ? 'LOP' : l.type[0].toUpperCase() + l.type.slice(1)}</td>
                    <td className="nowrap">{fmtDate(l.from_date)}{l.to_date !== l.from_date && ` – ${fmtDate(l.to_date)}`}</td>
                    <td className="num">{l.days}</td>
                    <td className="small">{l.reason || '—'}</td>
                    <td><Badge status={l.status} />{l.decided_by_name && <div className="muted small">by {l.decided_by_name}</div>}</td>
                    {manager && (
                      <td className="nowrap">
                        {l.status === 'pending' && <>
                          <button className="btn btn-sm btn-primary" onClick={() => decide(l.id, 'approved')}>Approve</button>{' '}
                          <button className="btn btn-sm" onClick={() => decide(l.id, 'rejected')}>Reject</button>
                        </>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {applying && <LeaveForm balance={lv.data.balance} onClose={() => setApplying(false)} onSaved={lv.reload} />}
    </div>
  );
}

function Overtime() {
  const ot = useApi('/hr/overtime');
  const [error, setError] = useState('');
  const decide = async (id, status) => {
    setError('');
    try { await api.put(`/hr/overtime/${id}`, { status }); ot.reload(); } catch (e) { setError(e.message); }
  };
  if (!ot.data) return <Loading />;
  return (
    <section className="card flush">
      <ErrorNote error={error} />
      {ot.data.length === 0 ? <Empty>No overtime recorded.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Staff</th><th>In – out</th><th>Worked</th><th>Overtime</th><th>Status</th><th /></tr></thead>
            <tbody>
              {ot.data.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{fmtDate(a.date)}</td>
                  <td><div className="strong">{a.name}</div><div className="muted small">{a.title}</div></td>
                  <td className="nowrap">{fmtTime(a.check_in)} – {fmtTime(a.check_out)}</td>
                  <td>{fmtMins(a.worked_minutes)}</td>
                  <td className="strong">{fmtMins(a.ot_minutes)}</td>
                  <td><Badge status={a.ot_status} /></td>
                  <td className="nowrap">{a.ot_status === 'pending' && <>
                    <button className="btn btn-sm btn-primary" onClick={() => decide(a.id, 'approved')}>Approve</button>{' '}
                    <button className="btn btn-sm" onClick={() => decide(a.id, 'rejected')}>Reject</button>
                  </>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function MyAttendance() {
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const list = useApi(`/hr/attendance${qs({ month })}`);
  const me = useApi('/hr/attendance/me');
  return (
    <div className="stack">
      <div className="toolbar">
        <label className="row-gap"><span className="muted small">Month</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} /></label>
        {me.data && <span className="muted small">Shift grace: {me.data.rules.grace_minutes} min · OT counts after {me.data.rules.ot_min_minutes} min extra</span>}
      </div>
      <section className="card flush">
        {!list.data ? <Loading /> : list.data.length === 0 ? <Empty>No attendance this month.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>In</th><th>Out</th><th>Location</th><th>Late</th><th>Worked</th><th>OT</th></tr></thead>
              <tbody>
                {list.data.map((a) => (
                  <tr key={a.id}>
                    <td className="nowrap">{fmtDate(a.date)}</td>
                    <td>{fmtTime(a.check_in)}</td>
                    <td>{a.check_out ? fmtTime(a.check_out) : '—'}</td>
                    <td><GeoTag status={a.geo_status} distance={a.distance_m} /></td>
                    <td>{a.late_minutes ? <span className="warn-text">{a.late_minutes}m</span> : '—'}</td>
                    <td>{a.worked_minutes ? fmtMins(a.worked_minutes) : '—'}</td>
                    <td>{a.ot_minutes ? <>{fmtMins(a.ot_minutes)} <Badge status={a.ot_status} /></> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function Attendance() {
  const { can, user } = useAuth();
  const manager = can('manager');
  const [tab, setTab] = useState(manager ? 'today' : 'mine');
  const tabs = [
    ...(manager ? [{ value: 'today', label: 'Today' }] : []),
    ...(user.role !== 'owner' ? [{ value: 'mine', label: 'My attendance' }] : []),
    { value: 'leaves', label: manager ? 'Leave requests' : 'My leave' },
    ...(manager ? [{ value: 'ot', label: 'Overtime approval' }] : []),
  ];
  return (
    <div className="stack">
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'today' && <TodayBoard />}
      {tab === 'mine' && <MyAttendance />}
      {tab === 'leaves' && <Leaves manager={manager} />}
      {tab === 'ot' && <Overtime />}
    </div>
  );
}
