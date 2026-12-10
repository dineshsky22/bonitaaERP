import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, tx, today, nowLocal, shiftDays, getSetting, setSetting, UPLOAD_DIR, ymd } from '../db.js';
import { allow, isSuper } from '../auth.js';
import { h, required, HttpError, round2 } from '../util.js';
import { geoCheck, alertOutside, fence, saveFence } from '../geo.js';
import { evaluate, excuseGps, recordPing, saveTrackingConfig, trackingConfig } from '../tracking.js';

const r = Router();
const hrAdmin = allow('manager');
const canHr = (u) => isSuper(u) || u.role === 'manager';

/** HR rules. The probation pay-hold and LOP multipliers are still to be confirmed with Nitin; all are editable. */
export const DEFAULT_HR_RULES = {
  probation_days: 90,
  pay_hold_percent: 20,           // % of monthly net held during probation, released on confirmation
  lop_multiplier_applied: 1,      // leave applied as LOP: 1 day's pay deducted per day
  lop_multiplier_unapplied: 2,    // absent without applying leave: 2 days' pay deducted per day
  ot_rate_multiplier: 1.5,
  ot_min_minutes: 30,             // OT counted only beyond this many extra minutes
  shift_hours: 9,
  grace_minutes: 10,
  weekly_off: [0],                // Sunday
  leave_quota: { casual: 12, sick: 6 },
  rules_confirmed: false,
};
export const hrRules = () => ({ ...DEFAULT_HR_RULES, ...getSetting('hr_rules', {}) });

export const DOC_TYPES = [
  { type: 'pcc', label: 'Police clearance certificate (PCC)', required: true },
  { type: 'aadhaar', label: 'Aadhaar card (original seen + copy)', required: true },
  { type: 'pan', label: 'PAN card', required: true },
  { type: 'bank_statements', label: '6 months bank statements or payslips', required: true },
  { type: 'sslc_10', label: '10th marksheet', required: true },
  { type: 'hsc_12', label: '12th marksheet', required: true },
  { type: 'ug', label: 'UG degree marksheets', required: true },
  { type: 'pg', label: 'PG marksheets (if applicable)', required: false },
  { type: 'agreement', label: 'Signed employment agreement', required: true },
];

export function ensureDocChecklist(userId) {
  const ins = db.prepare('INSERT OR IGNORE INTO employee_documents (user_id, doc_type) VALUES (?, ?)');
  for (const d of DOC_TYPES) ins.run(userId, d.type);
}

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// ---------------------------------------------------------------- Rules
r.get('/rules', (req, res) => res.json(hrRules()));
r.put('/rules', allow(), h((req, res) => {
  const rules = { ...hrRules(), ...req.body };
  setSetting('hr_rules', rules);
  res.json(rules);
}));

// ---------------------------------------------------------------- Attendance
function myRecord(userId, date = today()) {
  return db.prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, date);
}

r.get('/attendance/me', (req, res) => {
  res.json({ today: myRecord(req.user.id) || null, rules: hrRules() });
});

export function checkIn(userId, source = 'web', at = new Date(), coords, track = false) {
  const date = ymd(at);
  if (myRecord(userId, date)) throw new HttpError(400, 'Already checked in today');
  const geo = source === 'web' ? geoCheck(userId, coords, 'check in') : null;
  const user = db.prepare('SELECT shift_start FROM users WHERE id = ?').get(userId);
  const time = nowLocal(at).slice(11, 16);
  const late = Math.max(0, toMin(time) - toMin(user.shift_start) - hrRules().grace_minutes);
  const info = db.prepare(`INSERT INTO attendance (user_id, date, check_in, late_minutes, source, lat, lng, distance_m, geo_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, date, time, late, source, geo?.lat ?? null, geo?.lng ?? null, geo?.distance_m ?? null, geo?.geo_status ?? null);
  if (geo?.geo_status === 'outside') alertOutside(userId, geo.distance_m, 'in', Number(info.lastInsertRowid));
  // Check-ins from the Android app are tracked live (GPS pings) until check-out.
  if (track && trackingConfig().enabled) db.prepare('UPDATE attendance SET tracked = 1, last_ping_at = ? WHERE id = ?').run(nowLocal(at), Number(info.lastInsertRowid));
  return myRecord(userId, date);
}

export function checkOut(userId, at = new Date(), coords) {
  const date = ymd(at);
  const rec = myRecord(userId, date);
  if (!rec) throw new HttpError(400, 'Check in first');
  if (rec.check_out) throw new HttpError(400, 'Already checked out today');
  const geo = geoCheck(userId, coords, 'check out');
  const rules = hrRules();
  const time = nowLocal(at).slice(11, 16);
  const worked = Math.max(0, toMin(time) - toMin(rec.check_in));
  const extra = worked - rules.shift_hours * 60;
  const ot = extra >= rules.ot_min_minutes ? extra : 0;
  db.prepare(`UPDATE attendance SET check_out = ?, worked_minutes = ?, ot_minutes = ?, ot_status = ?,
    out_lat = ?, out_lng = ?, out_distance_m = ?, out_geo_status = ? WHERE id = ?`)
    .run(time, worked, ot, ot ? 'pending' : null, geo.lat, geo.lng, geo.distance_m, geo.geo_status, rec.id);
  if (geo.geo_status === 'outside') alertOutside(userId, geo.distance_m, 'out', rec.id);
  return myRecord(userId, date);
}

r.post('/attendance/check-in', h((req, res) => res.json(checkIn(req.user.id, 'web', new Date(), req.body?.coords, !!req.body?.track))));
r.post('/attendance/check-out', h((req, res) => {
  const rec = checkOut(req.user.id, new Date(), req.body?.coords);
  if (rec.tracked) evaluate(rec.id); // final GPS-lost total for the day
  res.json(myRecord(req.user.id, rec.date));
}));

// Live GPS tracking (see tracking.js).
r.post('/attendance/ping', h((req, res) => res.json(recordPing(req.user.id, req.body || {}))));
r.get('/tracking', (req, res) => res.json(trackingConfig()));
r.put('/tracking', allow(), h((req, res) => res.json(saveTrackingConfig(req.body || {}))));
r.get('/attendance/:id/timeline', h((req, res) => {
  const a = db.prepare('SELECT user_id FROM attendance WHERE id = ?').get(req.params.id);
  if (!a) throw new HttpError(404, 'Attendance record not found');
  if (a.user_id !== req.user.id && !canHr(req.user)) throw new HttpError(403, 'Not allowed');
  res.json({ ...evaluate(Number(req.params.id)), pings: db.prepare('SELECT at, status, distance_m, reason FROM geo_pings WHERE attendance_id = ? ORDER BY at').all(req.params.id) });
}));
r.put('/attendance/:id/gps-excuse', hrAdmin, h((req, res) => res.json(excuseGps(Number(req.params.id), req.user.id, req.body?.excuse !== false, req.body?.note))));

/** GPS check-in geofence: everyone may read it (the check-in button shows the radius); only owner/admin change it. */
r.get('/geofence', (req, res) => res.json(fence()));
r.put('/geofence', allow(), h((req, res) => res.json(saveFence(req.body || {}))));

/** Who is in today: present, late, on leave, absent. */
r.get('/attendance/today', hrAdmin, (req, res) => {
  const date = req.query.date || today();
  const rows = db.prepare(`
    SELECT u.id, u.name, u.title, u.department, u.shift_start, u.shift_end, a.id AS attendance_id, a.check_in, a.check_out,
      a.late_minutes, a.worked_minutes, a.ot_minutes, a.ot_status, a.source,
      a.lat, a.lng, a.distance_m, a.geo_status, a.out_lat, a.out_lng, a.out_distance_m, a.out_geo_status,
      a.tracked, a.last_ping_at, a.gps_lost_minutes, a.gps_leave, a.gps_excused_by, a.gps_note,
      (SELECT type FROM leaves lv WHERE lv.user_id = u.id AND lv.status = 'approved' AND ? BETWEEN lv.from_date AND lv.to_date LIMIT 1) AS leave_type
    FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ?
    WHERE u.active = 1 AND u.role != 'owner' AND u.employment_status NOT IN ('exited','not_confirmed','onboarding') ORDER BY u.department, u.name`).all(date, date);
  for (const row of rows) {
    row.status = row.gps_leave ? 'gps_leave' : row.check_in ? (row.late_minutes > 0 ? 'late' : 'present') : row.leave_type ? 'on_leave' : 'absent';
  }
  res.json({ date, rows });
});

/** Month grid. Managers see everyone; others see themselves. */
r.get('/attendance', (req, res) => {
  const month = req.query.month || today().slice(0, 7);
  const userFilter = canHr(req.user) ? (req.query.user_id ? 'AND a.user_id = ?' : '') : 'AND a.user_id = ?';
  const params = [month];
  if (userFilter) params.push(canHr(req.user) ? req.query.user_id : req.user.id);
  res.json(db.prepare(`SELECT a.*, u.name FROM attendance a JOIN users u ON u.id = a.user_id
    WHERE substr(a.date,1,7) = ? ${userFilter} ORDER BY a.date DESC, u.name`).all(...params));
});

r.post('/attendance/manual', hrAdmin, h((req, res) => {
  required(req.body, ['user_id', 'date', 'check_in']);
  db.prepare(`INSERT INTO attendance (user_id, date, check_in, check_out, source) VALUES (?, ?, ?, ?, 'manual')
    ON CONFLICT(user_id, date) DO UPDATE SET check_in = excluded.check_in, check_out = excluded.check_out, source = 'manual'`)
    .run(req.body.user_id, req.body.date, req.body.check_in, req.body.check_out || null);
  const rec = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(req.body.user_id, req.body.date);
  if (rec.check_out) {
    const rules = hrRules();
    const worked = toMin(rec.check_out) - toMin(rec.check_in);
    const extra = worked - rules.shift_hours * 60;
    db.prepare('UPDATE attendance SET worked_minutes = ?, ot_minutes = ?, ot_status = ? WHERE id = ?')
      .run(worked, extra >= rules.ot_min_minutes ? extra : 0, extra >= rules.ot_min_minutes ? 'pending' : null, rec.id);
  }
  res.json(db.prepare('SELECT * FROM attendance WHERE id = ?').get(rec.id));
}));

/** Overtime approval queue. */
r.get('/overtime', hrAdmin, (req, res) => {
  res.json(db.prepare(`SELECT a.*, u.name, u.title FROM attendance a JOIN users u ON u.id = a.user_id
    WHERE a.ot_minutes > 0 ORDER BY CASE a.ot_status WHEN 'pending' THEN 0 ELSE 1 END, a.date DESC LIMIT 200`).all());
});
r.put('/overtime/:id', hrAdmin, h((req, res) => {
  if (!['approved', 'rejected'].includes(req.body.status)) throw new HttpError(400, 'Status must be approved or rejected');
  db.prepare('UPDATE attendance SET ot_status = ? WHERE id = ? AND ot_minutes > 0').run(req.body.status, req.params.id);
  res.json(db.prepare('SELECT * FROM attendance WHERE id = ?').get(req.params.id));
}));

// ---------------------------------------------------------------- Leave
function leaveDays(from, to) {
  const off = hrRules().weekly_off;
  let n = 0;
  for (let d = from; d <= to; d = shiftDays(d, 1)) if (!off.includes(new Date(d + 'T00:00:00').getDay())) n++;
  return n;
}

function balances(userId) {
  const rules = hrRules();
  const year = today().slice(0, 4);
  const used = Object.fromEntries(db.prepare(`SELECT type, SUM(days) AS d FROM leaves WHERE user_id = ? AND status = 'approved' AND substr(from_date,1,4) = ? GROUP BY type`)
    .all(userId, year).map((x) => [x.type, x.d]));
  return Object.fromEntries(Object.entries(rules.leave_quota).map(([t, q]) => [t, { quota: q, used: used[t] || 0, left: q - (used[t] || 0) }]));
}

r.get('/leaves', (req, res) => {
  const mine = !canHr(req.user) || req.query.scope === 'mine';
  res.json({
    leaves: db.prepare(`SELECT lv.*, u.name, d.name AS decided_by_name FROM leaves lv JOIN users u ON u.id = lv.user_id LEFT JOIN users d ON d.id = lv.decided_by
      ${mine ? 'WHERE lv.user_id = ?' : ''} ORDER BY CASE lv.status WHEN 'pending' THEN 0 ELSE 1 END, lv.from_date DESC LIMIT 300`).all(...(mine ? [req.user.id] : [])),
    balance: balances(req.user.id),
  });
});

r.post('/leaves', h((req, res) => {
  required(req.body, ['type', 'from_date', 'to_date']);
  if (!['casual', 'sick', 'lop'].includes(req.body.type)) throw new HttpError(400, 'Leave type must be casual, sick or lop');
  if (req.body.to_date < req.body.from_date) throw new HttpError(400, 'End date is before start date');
  const days = leaveDays(req.body.from_date, req.body.to_date);
  if (!days) throw new HttpError(400, 'Those dates are all weekly offs');
  if (req.body.type !== 'lop') {
    const b = balances(req.user.id)[req.body.type];
    if (b && days > b.left) throw new HttpError(400, `Only ${b.left} ${req.body.type} leave left. Apply the rest as LOP.`);
  }
  const userId = canHr(req.user) && req.body.user_id ? req.body.user_id : req.user.id;
  const info = db.prepare('INSERT INTO leaves (user_id, type, from_date, to_date, days, reason) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, req.body.type, req.body.from_date, req.body.to_date, days, req.body.reason || null);
  res.status(201).json(db.prepare('SELECT * FROM leaves WHERE id = ?').get(info.lastInsertRowid));
}));

r.put('/leaves/:id', hrAdmin, h((req, res) => {
  if (!['approved', 'rejected'].includes(req.body.status)) throw new HttpError(400, 'Status must be approved or rejected');
  db.prepare('UPDATE leaves SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(req.body.status, req.user.id, nowLocal(), req.params.id);
  res.json(db.prepare('SELECT * FROM leaves WHERE id = ?').get(req.params.id));
}));

// ---------------------------------------------------------------- Payroll
/**
 * Compute one employee's pay for a month.
 * - Working days = calendar days minus weekly offs.
 * - Each working day: present (attendance) | paid leave | LOP applied (×1) | absent without leave (×2).
 *   Days after today in the current month are counted as present (provisional).
 * - Probation: pay_hold_percent of net is held; all holds are released in the month of confirmation.
 */
export function computePay(user, month, rules = hrRules()) {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const t = today();
  const rows = db.prepare('SELECT date, gps_leave FROM attendance WHERE user_id = ? AND substr(date,1,7) = ? AND check_in IS NOT NULL').all(user.id, month);
  const att = new Set(rows.filter((a) => !a.gps_leave).map((a) => a.date));
  const gpsLeaveDays = new Set(rows.filter((a) => a.gps_leave).map((a) => a.date)); // GPS lost too long: counted as LOP
  const leaves = db.prepare(`SELECT * FROM leaves WHERE user_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ?`)
    .all(user.id, `${month}-31`, `${month}-01`);
  let working = 0, present = 0, paidLeave = 0, lopApplied = 0, unapplied = 0, notJoined = 0, future = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    if (rules.weekly_off.includes(new Date(date + 'T00:00:00').getDay())) continue;
    working++;
    if (user.joining_date && date < user.joining_date) { notJoined++; continue; }
    if (date > t) { future++; continue; }
    if (att.has(date)) { present++; continue; }
    if (gpsLeaveDays.has(date)) { lopApplied++; continue; }
    const lv = leaves.find((l) => date >= l.from_date && date <= l.to_date);
    if (lv) { lv.type === 'lop' ? lopApplied++ : paidLeave++; continue; }
    unapplied++;
  }
  const salary = Number(user.salary) || 0;
  const perDay = working ? salary / working : 0;
  const gross = round2(perDay * (working - notJoined));
  const lopDeduction = Math.min(gross, round2(perDay * (lopApplied * rules.lop_multiplier_applied + unapplied * rules.lop_multiplier_unapplied)));
  const otMinutes = db.prepare(`SELECT COALESCE(SUM(ot_minutes),0) AS n FROM attendance WHERE user_id = ? AND substr(date,1,7) = ? AND ot_status = 'approved'`).get(user.id, month).n;
  const otPay = round2((otMinutes / 60) * (perDay / rules.shift_hours) * rules.ot_rate_multiplier);
  const beforeHold = round2(gross - lopDeduction + otPay);
  const onProbation = ['probation', 'onboarding'].includes(user.employment_status);
  const hold = onProbation ? round2((beforeHold * rules.pay_hold_percent) / 100) : 0;
  let holdRelease = 0;
  if (user.employment_status === 'confirmed' && user.probation_decision_at?.slice(0, 7) === month) {
    holdRelease = round2(db.prepare('SELECT data FROM payroll WHERE user_id = ? AND month < ?').all(user.id, month)
      .reduce((s, p) => s + (JSON.parse(p.data).hold || 0), 0));
  }
  return {
    user_id: user.id, name: user.name, title: user.title, employee_code: user.employee_code, employment_status: user.employment_status,
    month, salary, working_days: working, present, paid_leave: paidLeave, lop_applied: lopApplied, absent_unapplied: unapplied,
    not_joined: notJoined, provisional_days: future, per_day: round2(perDay), gross, lop_deduction: lopDeduction,
    ot_minutes: otMinutes, ot_pay: otPay, hold, hold_release: holdRelease,
    net_pay: round2(beforeHold - hold + holdRelease),
  };
}

r.get('/payroll', hrAdmin, (req, res) => {
  const month = req.query.month || today().slice(0, 7);
  const finalized = db.prepare('SELECT * FROM payroll WHERE month = ?').all(month);
  if (finalized.length) {
    return res.json({ month, finalized: true, rows: finalized.map((p) => JSON.parse(p.data)), rules: hrRules() });
  }
  const users = db.prepare(`SELECT * FROM users WHERE active = 1 AND role != 'owner' AND salary > 0 AND employment_status NOT IN ('exited','not_confirmed','onboarding') ORDER BY department, name`).all();
  const rules = hrRules();
  res.json({ month, finalized: false, rows: users.map((u) => computePay(u, month, rules)), rules });
});

r.post('/payroll/finalize', allow(), h((req, res) => {
  required(req.body, ['month']);
  if (db.prepare('SELECT id FROM payroll WHERE month = ?').get(req.body.month)) throw new HttpError(400, 'Payroll for this month is already finalized');
  if (req.body.month >= today().slice(0, 7)) throw new HttpError(400, 'Finalize payroll only after the month ends');
  const users = db.prepare(`SELECT * FROM users WHERE active = 1 AND role != 'owner' AND salary > 0 AND employment_status NOT IN ('exited','not_confirmed','onboarding')`).all();
  tx(() => {
    for (const u of users) {
      const p = computePay(u, req.body.month);
      db.prepare('INSERT INTO payroll (month, user_id, data, net_pay) VALUES (?, ?, ?, ?)').run(req.body.month, u.id, JSON.stringify(p), p.net_pay);
    }
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Hiring checklist
r.get('/hiring/doc-types', (req, res) => res.json(DOC_TYPES));

r.get('/hiring', hrAdmin, (req, res) => {
  const users = db.prepare(`SELECT id, name, title, role, department, joining_date, employment_status, agreement_signed_at, salary, employee_code
    FROM users WHERE active = 1 AND role != 'owner' ORDER BY CASE employment_status WHEN 'onboarding' THEN 0 WHEN 'probation' THEN 1 ELSE 2 END, name`).all();
  for (const u of users) {
    ensureDocChecklist(u.id);
    const docs = db.prepare('SELECT doc_type, status FROM employee_documents WHERE user_id = ?').all(u.id);
    const req_ = DOC_TYPES.filter((d) => d.required).map((d) => d.type);
    u.docs_verified = docs.filter((d) => req_.includes(d.doc_type) && d.status === 'verified').length;
    u.docs_required = req_.length;
  }
  res.json(users);
});

r.get('/hiring/:userId', hrAdmin, h((req, res) => {
  const user = db.prepare(`SELECT id, name, title, role, department, phone, email, joining_date, employment_status, agreement_signed_at, salary,
    employee_code, shift_start, shift_end FROM users WHERE id = ?`).get(req.params.userId);
  if (!user) throw new HttpError(404, 'Employee not found');
  ensureDocChecklist(user.id);
  const docs = db.prepare(`SELECT d.*, u.name AS verified_by_name FROM employee_documents d LEFT JOIN users u ON u.id = d.verified_by WHERE d.user_id = ?`).all(user.id);
  user.documents = DOC_TYPES.map((t) => ({ ...t, ...docs.find((d) => d.doc_type === t.type) }));
  user.rules = hrRules();
  res.json(user);
}));

r.put('/docs/:id', hrAdmin, h((req, res) => {
  if (!['pending', 'received', 'verified'].includes(req.body.status)) throw new HttpError(400, 'Invalid status');
  db.prepare('UPDATE employee_documents SET status = ?, note = COALESCE(?, note), verified_by = ?, updated_at = ? WHERE id = ?')
    .run(req.body.status, req.body.note ?? null, req.body.status === 'verified' ? req.user.id : null, nowLocal(), req.params.id);
  res.json(db.prepare('SELECT * FROM employee_documents WHERE id = ?').get(req.params.id));
}));

/** Upload a scanned document as base64 JSON (max ~5 MB). */
r.post('/docs/:id/upload', hrAdmin, h((req, res) => {
  required(req.body, ['file_name', 'data']);
  const doc = db.prepare('SELECT * FROM employee_documents WHERE id = ?').get(req.params.id);
  if (!doc) throw new HttpError(404, 'Document not found');
  const buf = Buffer.from(String(req.body.data).replace(/^data:[^,]+,/, ''), 'base64');
  if (buf.length > 5 * 1024 * 1024) throw new HttpError(400, 'File is larger than 5 MB');
  const ext = path.extname(req.body.file_name).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
  const stored = `emp${doc.user_id}_${doc.doc_type}_${Date.now()}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, stored), buf);
  db.prepare(`UPDATE employee_documents SET file_path = ?, file_name = ?, status = CASE WHEN status = 'pending' THEN 'received' ELSE status END, updated_at = ? WHERE id = ?`)
    .run(stored, path.basename(req.body.file_name), nowLocal(), doc.id);
  res.json(db.prepare('SELECT * FROM employee_documents WHERE id = ?').get(doc.id));
}));

r.get('/docs/:id/file', hrAdmin, h((req, res) => {
  const doc = db.prepare('SELECT * FROM employee_documents WHERE id = ?').get(req.params.id);
  if (!doc?.file_path) throw new HttpError(404, 'No file uploaded');
  res.download(path.join(UPLOAD_DIR, path.basename(doc.file_path)), doc.file_name);
}));

r.post('/hiring/:userId/agreement-signed', hrAdmin, h((req, res) => {
  const at = req.body.date || today();
  tx(() => {
    ensureDocChecklist(req.params.userId);
    db.prepare('UPDATE users SET agreement_signed_at = ? WHERE id = ?').run(at, req.params.userId);
    db.prepare(`UPDATE employee_documents SET status = 'verified', verified_by = ?, updated_at = ? WHERE user_id = ? AND doc_type = 'agreement'`)
      .run(req.user.id, nowLocal(), req.params.userId);
  });
  res.json({ ok: true });
}));

/** Joining is allowed only when every required document is verified. Starts the probation clock. */
r.post('/hiring/:userId/start-probation', hrAdmin, h((req, res) => {
  const pending = db.prepare(`SELECT doc_type FROM employee_documents WHERE user_id = ? AND status != 'verified'`).all(req.params.userId)
    .map((d) => d.doc_type).filter((t) => DOC_TYPES.find((d) => d.type === t)?.required);
  if (pending.length) {
    const labels = pending.map((t) => DOC_TYPES.find((d) => d.type === t).label);
    throw new HttpError(400, `Cannot confirm joining. Still pending: ${labels.join('; ')}`);
  }
  db.prepare(`UPDATE users SET employment_status = 'probation', joining_date = ? WHERE id = ?`).run(req.body.joining_date || today(), req.params.userId);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Probation
r.get('/probation', hrAdmin, (req, res) => {
  const rules = hrRules();
  const t = today();
  const users = db.prepare(`SELECT * FROM users WHERE active = 1 AND (employment_status = 'probation' OR (probation_decision IS NOT NULL AND probation_decision_at >= ?))
    ORDER BY joining_date`).all(shiftDays(t, -60));
  res.json(users.map((u) => {
    const end = shiftDays(u.joining_date || t, rules.probation_days);
    const daysDone = Math.max(0, Math.round((new Date(t) - new Date(u.joining_date || t)) / 86400000));
    const att = db.prepare(`SELECT COUNT(*) AS present, COALESCE(SUM(late_minutes > 0),0) AS late FROM attendance WHERE user_id = ? AND date >= ? AND check_in IS NOT NULL`).get(u.id, u.joining_date || t);
    const lop = db.prepare(`SELECT COALESCE(SUM(days),0) AS d FROM leaves WHERE user_id = ? AND type = 'lop' AND status = 'approved' AND from_date >= ?`).get(u.id, u.joining_date || t).d;
    const held = db.prepare('SELECT data FROM payroll WHERE user_id = ?').all(u.id).reduce((s, p) => s + (JSON.parse(p.data).hold || 0), 0);
    const tasksDone = db.prepare(`SELECT COUNT(*) AS n FROM tasks WHERE assigned_to = ? AND status = 'done'`).get(u.id).n;
    return {
      id: u.id, name: u.name, title: u.title, department: u.department, joining_date: u.joining_date, salary: u.salary,
      employment_status: u.employment_status, probation_decision: u.probation_decision, probation_decision_at: u.probation_decision_at,
      probation_notes: u.probation_notes, probation_end: end, days_done: daysDone, days_left: Math.max(0, rules.probation_days - daysDone),
      present_days: att.present, late_days: att.late, lop_days: lop, pay_held: round2(held), tasks_done: tasksDone,
    };
  }));
});

r.post('/probation/:userId/decision', allow(), h((req, res) => {
  if (!['hire', 'not_hire'].includes(req.body.decision)) throw new HttpError(400, 'Decision must be hire or not_hire');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.userId);
  if (!u || u.employment_status !== 'probation') throw new HttpError(400, 'Employee is not on probation');
  db.prepare(`UPDATE users SET employment_status = ?, probation_decision = ?, probation_decision_at = ?, probation_notes = ?, active = ? WHERE id = ?`)
    .run(req.body.decision === 'hire' ? 'confirmed' : 'not_confirmed', req.body.decision, today(), req.body.notes || null,
      req.body.decision === 'hire' ? 1 : 0, u.id);
  db.prepare(`UPDATE alerts SET resolved_at = ? WHERE key = ? AND resolved_at IS NULL`).run(nowLocal(), `probation:${u.id}`);
  res.json({ ok: true });
}));

export default r;
