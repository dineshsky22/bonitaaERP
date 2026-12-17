import { Router } from 'express';
import { db, today, nowLocal, shiftDays, raiseAlert, getSetting, setSetting } from '../db.js';
import { allow } from '../auth.js';
import { h } from '../util.js';
import { hrRules } from './hr.js';
import { featureOn } from '../modules.js';

/** Which automatic owner alerts are on. Editable on the Alerts page. */
export const DEFAULT_ALERT_RULES = {
  cctv: true, low_stock: true, follow_up: true, machine_idle: true, missed_call: true, hr: true, product_check: true, doctor_overdue: true,
  machine_idle_hours: 3, doctor_overdue_minutes: 15,
};
export const alertRules = () => ({ ...DEFAULT_ALERT_RULES, ...getSetting('alert_rules', {}) });

/**
 * Doctor overdue: tells the owner when a doctor is behind. One alert per doctor for each of:
 *  - today's appointments whose slot ended (plus the grace minutes) but are not marked completed;
 *  - the doctor's tasks past their due date.
 * It closes itself when the doctor catches up, and comes back after "Resolve" only if something new is overdue.
 */
function checkDoctorOverdue(t, graceMin) {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const open = new Set();
  const put = (key, severity, title, message, link) => {
    open.add(key);
    const last = db.prepare('SELECT id, message, resolved_at FROM alerts WHERE key = ? ORDER BY id DESC LIMIT 1').get(key);
    if (last && last.message === message) return;
    if (last && !last.resolved_at) db.prepare('UPDATE alerts SET severity = ?, title = ?, message = ?, read_at = NULL WHERE id = ?').run(severity, title, message, last.id);
    else raiseAlert({ key, type: 'doctor_overdue', severity, title, message, link });
  };
  const listed = (rows) => rows.slice(0, 4).join(', ') + (rows.length > 4 ? ` and ${rows.length - 4} more` : '');
  for (const d of db.prepare("SELECT id, name FROM users WHERE role = 'doctor' AND active = 1").all()) {
    const late = db.prepare(`SELECT a.time, p.name AS patient, COALESCE(s.duration_min, 30) AS mins FROM appointments a
      JOIN patients p ON p.id = a.patient_id LEFT JOIN services s ON s.id = a.service_id
      WHERE a.doctor_id = ? AND a.date = ? AND a.status IN ('scheduled','checked_in') ORDER BY a.time`).all(d.id, t)
      .filter((a) => toMin(a.time) + a.mins + graceMin <= nowMin);
    if (late.length) {
      put(`doctor_overdue:appt:${d.id}:${t}`, 'high', `${d.name}: ${late.length} appointment${late.length > 1 ? 's' : ''} overdue`,
        `Not completed yet: ${listed(late.map((a) => `${a.time} ${a.patient}`))}.`, `/doctors/schedule?doctor=${d.id}&date=${t}`);
    }
    const tasks = db.prepare("SELECT title, due_date FROM tasks WHERE assigned_to = ? AND status != 'done' AND due_date < ? ORDER BY due_date").all(d.id, t);
    if (tasks.length) {
      put(`doctor_overdue:task:${d.id}`, 'medium', `${d.name}: ${tasks.length} task${tasks.length > 1 ? 's' : ''} overdue`,
        `${listed(tasks.map((x) => `${x.title} (due ${x.due_date})`))}.`, '/tasks');
    }
  }
  for (const a of db.prepare("SELECT id, key FROM alerts WHERE type = 'doctor_overdue' AND resolved_at IS NULL").all()) {
    if (!open.has(a.key)) db.prepare('UPDATE alerts SET resolved_at = ? WHERE id = ?').run(nowLocal(), a.id);
  }
}

/** Rule-based checks. Runs every few minutes and on demand; each alert is de-duplicated by key. */
export function runAlertChecks() {
  const rules = alertRules();
  const t = today();
  const hour = new Date().getHours();

  if (rules.low_stock) {
    for (const m of db.prepare('SELECT * FROM medicines WHERE stock <= reorder_level').all()) {
      raiseAlert({ key: `low_stock:${m.id}`, type: 'low_stock', severity: m.stock === 0 ? 'high' : 'medium',
        title: `Low stock: ${m.name}`, message: `${m.stock} ${m.unit} left (reorder at ${m.reorder_level}).`, link: '/inventory' });
    }
    // Auto-resolve when restocked.
    db.prepare(`UPDATE alerts SET resolved_at = ? WHERE type = 'low_stock' AND resolved_at IS NULL AND
      CAST(substr(key, 11) AS INTEGER) IN (SELECT id FROM medicines WHERE stock > reorder_level)`).run(nowLocal());
  }

  // CRM switched off: its follow-up and missed-call alerts belong to the separate CRM, so close any left open.
  if (!featureOn('crm')) {
    db.prepare("UPDATE alerts SET resolved_at = ? WHERE type IN ('follow_up', 'missed_call') AND resolved_at IS NULL").run(nowLocal());
  }

  if (rules.follow_up && featureOn('crm')) {
    const overdue = db.prepare(`SELECT l.*, u.name AS assigned_name FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
      WHERE l.status IN ('new','contacted','visited') AND l.next_follow_up < ?`).all(t);
    for (const l of overdue) {
      raiseAlert({ key: `follow_up:${l.id}:${l.next_follow_up}`, type: 'follow_up', severity: l.source === 'walk_in' ? 'high' : 'medium',
        title: `Missed follow-up: ${l.name}${l.source === 'walk_in' ? ' (walk-in)' : ''}`,
        message: `Was due ${l.next_follow_up}${l.assigned_name ? `, assigned to ${l.assigned_name}` : ''}.`, link: '/leads' });
    }
  }

  if (rules.machine_idle && hour >= 11 && hour < 18) {
    const cutoff = new Date(Date.now() - rules.machine_idle_hours * 3600000);
    const cutoffStr = nowLocal(cutoff);
    for (const m of db.prepare("SELECT * FROM machines WHERE active = 1 AND kind = 'machine'").all()) {
      const busy = db.prepare(`SELECT id FROM machine_sessions WHERE machine_id = ? AND (ended_at IS NULL OR ended_at >= ?)`).get(m.id, cutoffStr);
      if (!busy) {
        raiseAlert({ key: `machine_idle:${m.id}:${t}`, type: 'machine_idle', severity: 'low',
          title: `Machine idle: ${m.name}`, message: `Not used in the last ${rules.machine_idle_hours} hours today.`, link: '/machines' });
      }
    }
  }

  if (rules.doctor_overdue) checkDoctorOverdue(t, rules.doctor_overdue_minutes);

  if (rules.hr) {
    const pr = hrRules();
    for (const u of db.prepare(`SELECT * FROM users WHERE employment_status = 'probation' AND active = 1`).all()) {
      const end = shiftDays(u.joining_date || t, pr.probation_days);
      if (end <= shiftDays(t, 7)) {
        raiseAlert({ key: `probation:${u.id}`, type: 'hr', severity: end <= t ? 'high' : 'medium',
          title: `Probation decision due: ${u.name}`, message: `90-day probation ends ${end}. Decide hire / don't hire.`, link: '/hr/probation' });
      }
    }
    const pendingLeaves = db.prepare(`SELECT COUNT(*) AS n FROM leaves WHERE status = 'pending'`).get().n;
    if (pendingLeaves) {
      raiseAlert({ key: `leaves_pending:${t}`, type: 'hr', severity: 'low', title: `${pendingLeaves} leave request(s) waiting`,
        message: 'Approve or reject in Attendance & leave.', link: '/hr/attendance' });
    }
  }
}

const r = Router();
r.use(allow('manager'));

r.get('/', (req, res) => {
  const where = [];
  if (req.query.status === 'resolved') where.push('resolved_at IS NOT NULL');
  else if (req.query.status !== 'all') where.push('resolved_at IS NULL');
  const params = [];
  if (req.query.type) { where.push('type = ?'); params.push(req.query.type); }
  res.json(db.prepare(`SELECT * FROM alerts ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at DESC LIMIT 300`).all(...params));
});

r.get('/count', (req, res) => {
  res.json(db.prepare(`SELECT COUNT(*) AS open, SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread,
    SUM(CASE WHEN severity = 'high' THEN 1 ELSE 0 END) AS high FROM alerts WHERE resolved_at IS NULL`).get());
});

r.post('/check', h((req, res) => { runAlertChecks(); res.json({ ok: true }); }));
r.post('/read-all', h((req, res) => {
  db.prepare('UPDATE alerts SET read_at = ? WHERE read_at IS NULL').run(nowLocal());
  res.json({ ok: true });
}));
r.post('/:id/resolve', h((req, res) => {
  db.prepare('UPDATE alerts SET resolved_at = ?, read_at = COALESCE(read_at, ?) WHERE id = ?').run(nowLocal(), nowLocal(), req.params.id);
  res.json({ ok: true });
}));

r.get('/rules', (req, res) => res.json(alertRules()));
r.put('/rules', allow(), h((req, res) => {
  const rules = { ...alertRules(), ...req.body };
  setSetting('alert_rules', rules);
  res.json(rules);
}));

export default r;
