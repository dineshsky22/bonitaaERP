/**
 * Live GPS tracking while staff are checked in from the Android app.
 *
 * The app sends a ping every few minutes (position, or "GPS off" when location is turned off or unavailable).
 * A good ping is one inside the clinic geofence (or anywhere for field staff on the exempt list).
 * "GPS lost" time is any stretch between good pings longer than the grace period: GPS off, phone silent, or
 * outside the clinic. When the day's lost time reaches the limit, the day is marked "Leave (GPS)" (counted as LOP
 * in payroll) and the owner is alerted. A manager can excuse it from the attendance board.
 *
 * Settings → GPS check-in → Live tracking. Only check-ins made from the app are tracked (desk check-ins are not).
 * Expo Go can only ping while the app is open; the installed APK can add background pings later without changing
 * this server logic (POST /api/hr/attendance/ping is the only entry point).
 */
import { db, getSetting, setSetting, raiseAlert, nowLocal, today } from './db.js';
import { HttpError } from './util.js';
import { distanceM, fence, fillDemoGeo, fmtDist } from './geo.js';

export const DEFAULT_TRACKING = {
  enabled: true,
  ping_every_min: 5,     // how often the app sends its position
  grace_min: 10,         // a gap shorter than this is ignored (lifts, basement rooms, weak signal)
  leave_after_min: 30,   // total GPS-lost minutes in a day that turn the day into leave
  action: 'leave',       // 'leave' = mark the day as leave (LOP) | 'flag' = only alert the owner
  demo: true,            // fill demo pings for today's check-ins (turn off at go-live)
};

export const trackingConfig = () => ({ ...DEFAULT_TRACKING, ...getSetting('tracking', {}) });

export function saveTrackingConfig(body) {
  const t = { ...trackingConfig() };
  const num = (k, min, max) => {
    if (body[k] === undefined) return;
    const n = Number(body[k]);
    if (!(n >= min && n <= max)) throw new HttpError(400, `${k.replace(/_/g, ' ')} must be between ${min} and ${max}`);
    t[k] = Math.round(n);
  };
  if ('enabled' in body) t.enabled = !!body.enabled;
  if ('demo' in body) t.demo = !!body.demo;
  num('ping_every_min', 1, 30);
  num('grace_min', 2, 60);
  num('leave_after_min', 5, 480);
  if (body.action !== undefined) {
    if (!['leave', 'flag'].includes(body.action)) throw new HttpError(400, 'Action must be leave or flag');
    t.action = body.action;
  }
  setSetting('tracking', t);
  return t;
}

db.exec(`CREATE TABLE IF NOT EXISTS geo_pings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
  at TEXT NOT NULL,                 -- local time YYYY-MM-DD HH:MM:SS
  lat REAL, lng REAL, accuracy_m INTEGER, distance_m INTEGER,
  status TEXT NOT NULL,             -- inside | field | outside | off
  reason TEXT,                      -- why there was no position (permission, unavailable)
  source TEXT NOT NULL DEFAULT 'app'
);
CREATE INDEX IF NOT EXISTS idx_pings_att ON geo_pings(attendance_id, at);`);
{
  const have = db.prepare('PRAGMA table_info(attendance)').all().map((c) => c.name);
  for (const [col, type] of [['tracked', 'INTEGER NOT NULL DEFAULT 0'], ['last_ping_at', 'TEXT'], ['gps_lost_minutes', 'INTEGER NOT NULL DEFAULT 0'],
    ['gps_leave', 'INTEGER NOT NULL DEFAULT 0'], ['gps_excused_by', 'INTEGER'], ['gps_note', 'TEXT']]) {
    if (!have.includes(col)) db.exec(`ALTER TABLE attendance ADD COLUMN ${col} ${type}`);
  }
}

const GOOD = ['inside', 'field'];
const toTs = (s) => new Date(s.replace(' ', 'T')).getTime();
const mins = (a, b) => Math.max(0, Math.round((b - a) / 60000));

/** Record one ping from the app. body: { lat, lng, accuracy } or { off: true, reason }. */
export function recordPing(userId, body = {}) {
  const cfg = trackingConfig();
  const att = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, today());
  if (!att || !att.check_in || att.check_out) return { tracking: false, reason: 'not checked in' };
  if (!cfg.enabled || !att.tracked) return { tracking: false, reason: 'tracking off' };
  const f = fence();
  let row;
  if (!body.off && Number.isFinite(Number(body.lat)) && Number.isFinite(Number(body.lng))) {
    const p = { lat: Number(body.lat), lng: Number(body.lng) };
    const d = distanceM(f, p);
    row = { ...p, accuracy_m: Math.round(Number(body.accuracy) || 0) || null, distance_m: d,
      status: d <= f.radius_m ? 'inside' : f.exempt.includes(Number(userId)) ? 'field' : 'outside', reason: null };
  } else {
    row = { lat: null, lng: null, accuracy_m: null, distance_m: null, status: 'off', reason: String(body.reason || 'GPS off').slice(0, 60) };
  }
  const at = nowLocal();
  db.prepare(`INSERT INTO geo_pings (user_id, attendance_id, at, lat, lng, accuracy_m, distance_m, status, reason, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, att.id, at, row.lat, row.lng, row.accuracy_m, row.distance_m, row.status, row.reason, body.source === 'demo' ? 'demo' : 'app');
  db.prepare('UPDATE attendance SET last_ping_at = ? WHERE id = ?').run(at, att.id);
  const result = evaluate(att.id);
  return { tracking: true, status: row.status, distance_m: row.distance_m, ...result, every_min: cfg.ping_every_min };
}

/**
 * Work out the day's timeline and GPS-lost minutes for one attendance row, and mark leave when over the limit.
 * Segments: ok (at the clinic), lost (GPS off / no ping / outside).
 */
export function evaluate(attendanceId, now = nowLocal()) {
  const cfg = trackingConfig();
  const att = db.prepare('SELECT a.*, u.name FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.id = ?').get(attendanceId);
  if (!att || !att.tracked || !att.check_in) return { lost_minutes: 0, segments: [], gps_leave: false };
  const start = toTs(`${att.date} ${att.check_in}:00`);
  const endStr = att.check_out ? `${att.date} ${att.check_out}:00` : now.slice(0, 10) === att.date ? now : `${att.date} 23:59:00`;
  const end = Math.max(toTs(endStr), start);
  const pings = db.prepare('SELECT at, status, distance_m, reason FROM geo_pings WHERE attendance_id = ? ORDER BY at').all(att.id);

  const segments = [];
  let lost = 0;
  let lastOk = GOOD.includes(att.geo_status) || att.geo_status === null ? start : null; // a check-in outside starts "lost"
  let lostFrom = lastOk === null ? start : null;
  let why = lastOk === null ? 'outside' : null;
  const closeLost = (t) => {
    const from = lostFrom ?? lastOk;
    const span = mins(from, t);
    const counted = lostFrom !== null ? span : Math.max(0, span - cfg.grace_min);
    if (counted > 0) { lost += counted; segments.push({ from: from, to: t, kind: 'lost', reason: why || 'no signal', minutes: counted }); }
  };
  for (const p of pings) {
    const t = Math.min(Math.max(toTs(p.at), start), end);
    if (GOOD.includes(p.status)) {
      const gap = lostFrom !== null || (lastOk !== null && mins(lastOk, t) > cfg.grace_min);
      if (gap) closeLost(t);
      const prev = segments[segments.length - 1];
      if (!gap && prev?.kind === 'ok') prev.to = t;
      else segments.push({ from: gap ? t : (lastOk ?? t), to: t, kind: 'ok' });
      lastOk = t; lostFrom = null; why = null;
    } else if (lostFrom === null) {
      // First bad ping: the lost stretch started at the last good fix.
      lostFrom = lastOk ?? start;
      why = p.status === 'off' ? (p.reason || 'GPS off') : `outside (${fmtDist(p.distance_m)})`;
      lastOk = null;
    }
  }
  if (lostFrom !== null || (lastOk !== null && mins(lastOk, end) > cfg.grace_min)) {
    if (lostFrom === null) why = 'no ping from the phone';
    closeLost(end);
  } else if (segments.length && segments[segments.length - 1].kind === 'ok') segments[segments.length - 1].to = end;

  db.prepare('UPDATE attendance SET gps_lost_minutes = ? WHERE id = ?').run(lost, att.id);
  let gpsLeave = !!att.gps_leave;
  if (lost >= cfg.leave_after_min && !att.gps_excused_by) {
    if (cfg.action === 'leave' && !att.gps_leave) {
      db.prepare('UPDATE attendance SET gps_leave = 1 WHERE id = ?').run(att.id);
      gpsLeave = true;
    }
    raiseAlert({
      key: `gps-lost-${att.id}`, type: 'hr', severity: 'high',
      title: cfg.action === 'leave' ? `${att.name}: marked as leave (GPS lost ${lost} min)` : `${att.name}: GPS lost for ${lost} min`,
      message: `GPS was off or outside the clinic for ${lost} minutes today (limit ${cfg.leave_after_min}). Check the attendance board to excuse it.`,
      link: '/hr/attendance',
    });
  }
  const fmt = (t) => new Date(t).toTimeString().slice(0, 5);
  return {
    lost_minutes: lost, gps_leave: gpsLeave, limit_min: cfg.leave_after_min,
    segments: segments.map((s) => ({ ...s, from: fmt(s.from), to: fmt(s.to) })),
  };
}

/** Run every minute: catches phones that went silent (switched off, app killed, no network). */
export function sweepTracking() {
  if (!trackingConfig().enabled) return;
  const open = db.prepare(`SELECT id FROM attendance WHERE date = ? AND tracked = 1 AND check_in IS NOT NULL AND check_out IS NULL`).all(today());
  for (const a of open) evaluate(a.id);
}

/** Manager excuses (or un-excuses) a GPS leave, e.g. the phone died or the person was sent out on work. */
export function excuseGps(attendanceId, managerId, excuse, note) {
  const att = db.prepare('SELECT id FROM attendance WHERE id = ?').get(attendanceId);
  if (!att) throw new HttpError(404, 'Attendance record not found');
  if (excuse) db.prepare('UPDATE attendance SET gps_leave = 0, gps_excused_by = ?, gps_note = ? WHERE id = ?').run(managerId, note || null, attendanceId);
  else {
    db.prepare('UPDATE attendance SET gps_excused_by = NULL, gps_note = NULL WHERE id = ?').run(attendanceId);
    evaluate(attendanceId);
  }
  return db.prepare('SELECT id, gps_leave, gps_excused_by, gps_note, gps_lost_minutes FROM attendance WHERE id = ?').get(attendanceId);
}

/**
 * Demo: give today's checked-in staff a ping history so the board shows live tracking. One person's phone
 * "goes silent" for 45 minutes, so the demo shows a GPS leave. Runs once a day, only while nobody has real pings.
 */
export function fillDemoPings() {
  const cfg = trackingConfig();
  if (!cfg.enabled || !cfg.demo) return;
  const d = today();
  if (db.prepare('SELECT 1 FROM geo_pings p JOIN attendance a ON a.id = p.attendance_id WHERE a.date = ? LIMIT 1').get(d)) return keepDemoPhonesAlive(d, cfg);
  fillDemoCheckIns(d);
  const rows = db.prepare(`SELECT a.id, a.user_id, a.check_in, a.check_out, a.geo_status FROM attendance a JOIN users u ON u.id = a.user_id
    WHERE a.date = ? AND a.check_in IS NOT NULL AND a.source = 'demo' ORDER BY u.name`).all(d);
  if (!rows.length) return;
  const f = fence();
  const now = Date.now();
  const ins = db.prepare(`INSERT INTO geo_pings (user_id, attendance_id, at, lat, lng, accuracy_m, distance_m, status, reason, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'demo')`);
  const local = (t) => nowLocal(new Date(t));
  rows.forEach((r, i) => {
    db.prepare('UPDATE attendance SET tracked = 1 WHERE id = ?').run(r.id);
    const field = f.exempt.includes(r.user_id);
    const start = toTs(`${d} ${r.check_in}:00`);
    const end = r.check_out ? toTs(`${d} ${r.check_out}:00`) : now;
    const silent = i === 1 && !field ? [end - 75 * 60000, end - 30 * 60000] : null; // phone silent for 45 min
    let last = null;
    for (let t = start + cfg.ping_every_min * 60000; t <= end; t += cfg.ping_every_min * 60000) {
      if (silent && t > silent[0] && t < silent[1]) {
        if (t - silent[0] < cfg.ping_every_min * 60000) ins.run(r.user_id, r.id, local(t), null, null, null, null, 'off', 'Location turned off');
        continue;
      }
      const m = field ? 1500 + ((t / 60000) % 40) * 60 : 10 + ((t / 60000 + i * 7) % 60);
      const lat = f.lat + m / 111320 * 0.6, lng = f.lng + m / 111320 * 0.8;
      ins.run(r.user_id, r.id, local(t), lat, lng, 12, Math.round(m), m <= f.radius_m ? 'inside' : field ? 'field' : 'outside', null);
      last = local(t);
    }
    if (last) db.prepare('UPDATE attendance SET last_ping_at = ? WHERE id = ?').run(last, r.id);
    evaluate(r.id);
  });
}

/**
 * Demo only: staff who would normally be in by now get a check-in for today (source 'demo'), so the live
 * board is not empty on demo days. Skips people on approved leave; about 1 in 10 is absent; never touches
 * anyone who already has a record today. Turned off with the same "demo" switch as the pings.
 */
function fillDemoCheckIns(d) {
  if (new Date(d + 'T00:00:00').getDay() === 0) return; // Sunday: clinic closed
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const staff = db.prepare(`SELECT u.id, u.shift_start FROM users u WHERE u.active = 1 AND u.role != 'owner'
    AND u.employment_status NOT IN ('exited','not_confirmed','onboarding') AND (u.joining_date IS NULL OR u.joining_date <= ?)
    AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.user_id = u.id AND a.date = ?)
    AND NOT EXISTS (SELECT 1 FROM leaves l WHERE l.user_id = u.id AND l.status = 'approved' AND ? BETWEEN l.from_date AND l.to_date)`).all(d, d, d);
  const ins = db.prepare(`INSERT INTO attendance (user_id, date, check_in, late_minutes, source, tracked) VALUES (?, ?, ?, ?, 'demo', 1)`);
  for (const u of staff) {
    const seed = (u.id * 37 + Number(d.slice(8, 10)) * 11) % 100;
    if (seed < 10) continue; // absent today
    const start = Number(u.shift_start.slice(0, 2)) * 60 + Number(u.shift_start.slice(3, 5));
    const lateBy = seed > 88 ? 15 + (seed % 20) : (seed % 15) - 8;
    const inMin = start + lateBy;
    if (inMin > nowMin) continue; // not in yet
    const hm = `${String(Math.floor(inMin / 60)).padStart(2, '0')}:${String(inMin % 60).padStart(2, '0')}`;
    ins.run(u.id, d, hm, Math.max(0, lateBy - 10));
  }
  fillDemoGeo();
}

/** Demo phones keep sending a ping every few minutes (inside the clinic; field staff out in the city), filling any missed rounds. */
function keepDemoPhonesAlive(d, cfg) {
  const f = fence();
  const step = cfg.ping_every_min * 60000;
  const rows = db.prepare(`SELECT id, user_id, check_in, last_ping_at FROM attendance WHERE date = ? AND source = 'demo' AND tracked = 1 AND check_out IS NULL`).all(d);
  const ins = db.prepare(`INSERT INTO geo_pings (user_id, attendance_id, at, lat, lng, accuracy_m, distance_m, status, reason, source) VALUES (?, ?, ?, ?, ?, 12, ?, ?, NULL, 'demo')`);
  for (const r of rows) {
    const field = f.exempt.includes(r.user_id);
    let t0 = toTs(r.last_ping_at || `${d} ${r.check_in}:00`);
    let last = null;
    for (let t = t0 + step; t <= Date.now(); t += step) {
      const m = field ? 1800 : Math.round(15 + ((t / 60000 + r.id * 7) % 55));
      ins.run(r.user_id, r.id, nowLocal(new Date(t)), f.lat + (m / 111320) * 0.6, f.lng + (m / 111320) * 0.8, m, field ? 'field' : m <= f.radius_m ? 'inside' : 'outside');
      last = nowLocal(new Date(t));
    }
    if (last) { db.prepare('UPDATE attendance SET last_ping_at = ? WHERE id = ?').run(last, r.id); evaluate(r.id); }
  }
}
