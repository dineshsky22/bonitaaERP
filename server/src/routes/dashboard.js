import { Router } from 'express';
import { db, today } from '../db.js';
import { featureOn } from '../modules.js';

const r = Router();

r.get('/', (req, res) => {
  const t = today();
  const month = t.slice(0, 7);
  const isDoctor = req.user.role === 'doctor';
  const docFilter = isDoctor ? ' AND a.doctor_id = ?' : '';
  const docParams = isDoctor ? [req.user.id] : [];

  const apptToday = db.prepare(`
    SELECT a.id, a.time, a.status, p.name AS patient_name, p.id AS patient_id, u.name AS doctor_name, s.name AS service_name
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    LEFT JOIN users u ON u.id = a.doctor_id
    LEFT JOIN services s ON s.id = a.service_id
    WHERE a.date = ?${docFilter} ORDER BY a.time`).all(t, ...docParams);

  const one = (sql, ...p) => Object.values(db.prepare(sql).get(...p))[0] ?? 0;

  const stats = {
    patients_total: one(`SELECT COUNT(*) FROM patients WHERE kind = 'patient'`),
    patients_new_month: one(`SELECT COUNT(*) FROM patients WHERE kind = 'patient' AND substr(created_at, 1, 7) = ?`, month),
    appointments_today: apptToday.length,
    appointments_pending_today: apptToday.filter((a) => a.status === 'scheduled' || a.status === 'checked_in').length,
    revenue_today: one(`SELECT COALESCE(SUM(amount), 0) FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE pm.date = ? AND i.status != 'cancelled'`, t),
    revenue_month: one(`SELECT COALESCE(SUM(amount), 0) FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE substr(pm.date, 1, 7) = ? AND i.status != 'cancelled'`, month),
    outstanding: one(`SELECT COALESCE(SUM(total - paid), 0) FROM invoices WHERE status IN ('unpaid','partial')`),
    low_stock: one('SELECT COUNT(*) FROM medicines WHERE stock <= reorder_level'),
    leads_new_today: one(`SELECT COUNT(*) FROM leads WHERE substr(created_at,1,10) = ?`, t),
    walk_ins_today: one(`SELECT COUNT(*) FROM leads WHERE source = 'walk_in' AND substr(created_at,1,10) = ?`, t),
    follow_ups_due: one(`SELECT COUNT(*) FROM leads WHERE status IN ('new','contacted','visited') AND next_follow_up <= ?`, t),
    staff_present: one(`SELECT COUNT(*) FROM attendance WHERE date = ? AND check_in IS NOT NULL`, t),
    staff_total: one(`SELECT COUNT(*) FROM users WHERE active = 1 AND role != 'owner' AND employment_status NOT IN ('exited','not_confirmed','onboarding')`),
    machine_minutes_today: Math.round(one(`SELECT COALESCE(SUM(minutes),0) FROM machine_sessions WHERE machine_id IN (SELECT id FROM machines WHERE kind = 'machine') AND substr(started_at,1,10) = ?`, t)),
    machines_running: one(`SELECT COUNT(*) FROM machine_sessions WHERE machine_id IN (SELECT id FROM machines WHERE kind = 'machine') AND ended_at IS NULL`),
    cctv_today: one(`SELECT COUNT(*) FROM cctv_events WHERE substr(occurred_at,1,10) = ? AND severity != 'low'`, t),
    open_alerts: one(`SELECT COUNT(*) FROM alerts WHERE resolved_at IS NULL`),
    missed_calls: one(`SELECT COUNT(*) FROM calls WHERE status != 'answered' AND callback_done = 0`),
  };
  // CRM figures only when the CRM area is switched on.
  if (!featureOn('crm')) for (const k of ['leads_new_today', 'walk_ins_today', 'follow_ups_due', 'missed_calls']) delete stats[k];

  // Revenue for the last 7 days (for the chart).
  const revenue7 = db.prepare(`
    SELECT pm.date AS day, SUM(pm.amount) AS amount
    FROM payments pm JOIN invoices i ON i.id = pm.invoice_id
    WHERE pm.date >= date(?, '-6 days') AND i.status != 'cancelled'
    GROUP BY pm.date`).all(t);
  const byDay = Object.fromEntries(revenue7.map((r) => [r.day, r.amount]));
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(t + 'T00:00:00');
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.push({ day: key, amount: byDay[key] || 0 });
  }

  const lowStock = db.prepare('SELECT id, name, stock, reorder_level, unit FROM medicines WHERE stock <= reorder_level ORDER BY stock LIMIT 8').all();
  const expiring = db.prepare(`SELECT id, name, expiry_date, stock FROM medicines WHERE expiry_date IS NOT NULL AND expiry_date <= date(?, '+60 days') ORDER BY expiry_date LIMIT 8`).all(t);

  res.json({ today: t, stats, appointments_today: apptToday, revenue_7_days: days, low_stock: lowStock, expiring });
});

export default r;
