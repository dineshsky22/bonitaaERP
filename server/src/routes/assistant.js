import { Router } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { db, today, shiftDays, getSetting } from '../db.js';
import { allow } from '../auth.js';
import { h, HttpError, round2 } from '../util.js';
import { EVENT_TYPES } from './monitoring.js';
import { computePay, hrRules } from './hr.js';
import { revenueProjection } from '../projections.js';
import { doctorPerformance } from '../doctorPerformance.js';
import { featureOn } from '../modules.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

/** Credentials: ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile) on the server. */
export function assistantStatus() {
  const env = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  return { model: MODEL, credentials: env ? 'environment' : 'not set (uses `ant auth login` profile if present)', configured: env };
}

// ---------------------------------------------------------------- Read-only data functions
// Each returns plain JSON. They are used both as Claude tools and as "quick reports" in the UI.
const range = (a) => ({ from: a?.from || today(), to: a?.to || a?.from || today() });

export const DATA = {
  day_summary({ date } = {}) {
    const d = date || today();
    const one = (sql, ...p) => Object.values(db.prepare(sql).get(...p))[0] ?? 0;
    const out = {
      date: d,
      appointments: db.prepare(`SELECT status, COUNT(*) AS n FROM appointments WHERE date = ? GROUP BY status`).all(d),
      new_leads: one(`SELECT COUNT(*) FROM leads WHERE substr(created_at,1,10) = ?`, d),
      walk_ins: one(`SELECT COUNT(*) FROM leads WHERE source = 'walk_in' AND substr(created_at,1,10) = ?`, d),
      leads_converted: one(`SELECT COUNT(*) FROM lead_activities WHERE body = 'Converted to patient' AND substr(created_at,1,10) = ?`, d),
      collections_inr: one(`SELECT COALESCE(SUM(pm.amount),0) FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE pm.date = ? AND i.status != 'cancelled'`, d),
      invoices_raised: one(`SELECT COUNT(*) FROM invoices WHERE date = ? AND status != 'cancelled'`, d),
      calls: db.prepare(`SELECT status, COUNT(*) AS n FROM calls WHERE substr(started_at,1,10) = ? GROUP BY status`).all(d),
      staff_present: one(`SELECT COUNT(*) FROM attendance WHERE date = ? AND check_in IS NOT NULL`, d),
      staff_total: one(`SELECT COUNT(*) FROM users WHERE active = 1 AND role != 'owner'`),
      machine_minutes: round2(one(`SELECT COALESCE(SUM(minutes),0) FROM machine_sessions WHERE machine_id IN (SELECT id FROM machines WHERE kind = 'machine') AND substr(started_at,1,10) = ?`, d)),
      cctv_events: db.prepare(`SELECT severity, COUNT(*) AS n FROM cctv_events WHERE substr(occurred_at,1,10) = ? GROUP BY severity`).all(d),
      open_alerts: one(`SELECT COUNT(*) FROM alerts WHERE resolved_at IS NULL`),
      follow_ups_due: one(`SELECT COUNT(*) FROM leads WHERE status IN ('new','contacted','visited') AND next_follow_up <= ?`, d),
    };
    if (!featureOn('crm')) for (const k of ['new_leads', 'walk_ins', 'leads_converted', 'calls', 'follow_ups_due']) delete out[k];
    return out;
  },
  leads_report(a = {}) {
    const { from, to } = { from: a.from || shiftDays(today(), -30), to: a.to || today() };
    const where = ['substr(l.created_at,1,10) BETWEEN ? AND ?'];
    const params = [from, to];
    if (a.status) { where.push('l.status = ?'); params.push(a.status); }
    if (a.source) { where.push('l.source = ?'); params.push(a.source); }
    const rows = db.prepare(`SELECT l.id, l.name, l.source, l.channel, l.interest, l.status, l.next_follow_up, l.follow_up_count, l.lost_reason,
      substr(l.created_at,1,10) AS created, u.name AS assigned_to FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
      WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC LIMIT 60`).all(...params);
    const bySource = db.prepare(`SELECT source, COUNT(*) AS total, SUM(status = 'converted') AS converted FROM leads l
      WHERE substr(l.created_at,1,10) BETWEEN ? AND ? GROUP BY source`).all(from, to);
    return { from, to, by_source: bySource, leads: rows };
  },
  follow_ups_due() {
    return db.prepare(`SELECT l.id, l.name, l.phone, l.source, l.interest, l.status, l.next_follow_up, l.follow_up_count, l.notes,
      u.name AS assigned_to FROM leads l LEFT JOIN users u ON u.id = l.assigned_to
      WHERE l.status IN ('new','contacted','visited') AND l.next_follow_up <= ? ORDER BY l.source = 'walk_in' DESC, l.next_follow_up LIMIT 50`).all(today());
  },
  billing_report(a = {}) {
    const { from, to } = range(a);
    return {
      from, to,
      collected_inr: db.prepare(`SELECT COALESCE(SUM(pm.amount),0) AS n FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE pm.date BETWEEN ? AND ? AND i.status != 'cancelled'`).get(from, to).n,
      by_method: db.prepare(`SELECT pm.method, SUM(pm.amount) AS amount FROM payments pm JOIN invoices i ON i.id = pm.invoice_id WHERE pm.date BETWEEN ? AND ? AND i.status != 'cancelled' GROUP BY pm.method`).all(from, to),
      invoices: db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS billed, COALESCE(SUM(total - paid),0) AS due FROM invoices WHERE date BETWEEN ? AND ? AND status != 'cancelled'`).get(from, to),
      top_services: db.prepare(`SELECT ii.description, SUM(ii.amount) AS revenue, SUM(ii.qty) AS qty FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
        WHERE i.date BETWEEN ? AND ? AND i.status != 'cancelled' AND ii.item_type = 'service' GROUP BY ii.description ORDER BY revenue DESC LIMIT 8`).all(from, to),
      outstanding_all_time_inr: db.prepare(`SELECT COALESCE(SUM(total - paid),0) AS n FROM invoices WHERE status IN ('unpaid','partial')`).get().n,
    };
  },
  attendance_report({ date } = {}) {
    const d = date || today();
    return db.prepare(`SELECT u.name, u.title, u.shift_start, a.check_in, a.check_out, a.late_minutes, a.ot_minutes,
      (SELECT type FROM leaves lv WHERE lv.user_id = u.id AND lv.status = 'approved' AND ? BETWEEN lv.from_date AND lv.to_date) AS on_leave
      FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date = ? WHERE u.active = 1 AND u.role != 'owner' ORDER BY u.name`).all(d, d)
      .map((r) => ({ ...r, status: r.check_in ? (r.late_minutes ? `late by ${r.late_minutes} min` : 'present') : r.on_leave ? `on ${r.on_leave} leave` : 'absent' }));
  },
  stock_status({ low_only } = {}) {
    return db.prepare(`SELECT name, kind, category, stock, unit, reorder_level, price, expiry_date FROM medicines
      ${low_only ? 'WHERE stock <= reorder_level' : ''} ORDER BY stock - reorder_level LIMIT 80`).all();
  },
  machine_usage(a = {}) {
    const { from, to } = range(a);
    return {
      from, to,
      machines: db.prepare(`SELECT m.name, m.type, COUNT(s.id) AS sessions, ROUND(COALESCE(SUM(s.minutes),0),1) AS minutes,
        MAX(s.started_at) AS last_session FROM machines m LEFT JOIN machine_sessions s ON s.machine_id = m.id AND substr(s.started_at,1,10) BETWEEN ? AND ?
        WHERE m.active = 1 GROUP BY m.id ORDER BY minutes DESC`).all(from, to),
      running_now: db.prepare(`SELECT m.name, s.started_at, p.name AS patient FROM machine_sessions s JOIN machines m ON m.id = s.machine_id
        LEFT JOIN patients p ON p.id = s.patient_id WHERE s.ended_at IS NULL`).all(),
    };
  },
  cctv_events({ date, min_severity } = {}) {
    const d = date || today();
    const levels = min_severity === 'high' ? ['high'] : min_severity === 'medium' ? ['medium', 'high'] : ['low', 'medium', 'high'];
    return db.prepare(`SELECT e.occurred_at, e.type, e.severity, e.description, c.name AS camera, s.name AS staff,
      CASE WHEN e.acknowledged_at IS NULL THEN 'open' ELSE 'acknowledged' END AS state
      FROM cctv_events e LEFT JOIN cameras c ON c.id = e.camera_id LEFT JOIN users s ON s.id = e.staff_id
      WHERE substr(e.occurred_at,1,10) = ? AND e.severity IN (${levels.map(() => '?').join(',')}) ORDER BY e.occurred_at DESC LIMIT 60`)
      .all(d, ...levels).map((e) => ({ ...e, type: EVENT_TYPES[e.type]?.label || e.type }));
  },
  find_patient({ query }) {
    const q = `%${query}%`;
    const patients = db.prepare(`SELECT id, code, name, phone, gender, dob, allergies FROM patients WHERE name LIKE ? OR phone LIKE ? OR code LIKE ? LIMIT 5`).all(q, q, q);
    return patients.map((p) => ({
      ...p,
      recent_visits: db.prepare(`SELECT a.date, a.status, s.name AS service, u.name AS doctor, a.diagnosis, a.prescription FROM appointments a
        LEFT JOIN services s ON s.id = a.service_id LEFT JOIN users u ON u.id = a.doctor_id WHERE a.patient_id = ? ORDER BY a.date DESC LIMIT 5`).all(p.id),
      balance_due_inr: db.prepare(`SELECT COALESCE(SUM(total - paid),0) AS n FROM invoices WHERE patient_id = ? AND status IN ('unpaid','partial')`).get(p.id).n,
    }));
  },
  open_alerts() {
    return db.prepare(`SELECT type, severity, title, message, created_at FROM alerts WHERE resolved_at IS NULL
      ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at DESC LIMIT 40`).all();
  },
  appointments_report(a = {}) {
    const { from, to } = range(a);
    const where = ['a.date BETWEEN ? AND ?'];
    const params = [from, to];
    if (a.status) { where.push('a.status = ?'); params.push(a.status); }
    if (a.doctor) { where.push('u.name LIKE ?'); params.push(`%${a.doctor}%`); }
    const rows = db.prepare(`SELECT a.date, a.time, a.status, p.name AS patient, s.name AS service, u.name AS doctor, a.reason
      FROM appointments a JOIN patients p ON p.id = a.patient_id LEFT JOIN services s ON s.id = a.service_id LEFT JOIN users u ON u.id = a.doctor_id
      WHERE ${where.join(' AND ')} ORDER BY a.date, a.time LIMIT 120`).all(...params);
    const byStatus = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    return { from, to, total: rows.length, by_status: byStatus, appointments: rows };
  },
  doctors_overview(a = {}) {
    const { from, to } = { from: a.from || shiftDays(today(), -30), to: a.to || today() };
    const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return db.prepare(`SELECT id, name, specialization, title FROM users WHERE role = 'doctor' AND active = 1 ORDER BY name`).all().map((d) => ({
      name: d.name, specialization: d.specialization,
      appointments: db.prepare(`SELECT status, COUNT(*) AS n FROM appointments WHERE doctor_id = ? AND date BETWEEN ? AND ? GROUP BY status`).all(d.id, from, to),
      revenue_billed_inr: db.prepare(`SELECT COALESCE(SUM(i.total),0) AS n FROM invoices i JOIN appointments a ON a.id = i.appointment_id
        WHERE a.doctor_id = ? AND i.date BETWEEN ? AND ? AND i.status != 'cancelled'`).get(d.id, from, to).n,
      open_tasks: db.prepare(`SELECT COUNT(*) AS n FROM tasks WHERE assigned_to = ? AND status != 'done'`).get(d.id).n,
      schedule: db.prepare('SELECT weekday, start_time, end_time FROM doctor_schedules WHERE doctor_id = ? ORDER BY weekday').all(d.id)
        .map((s) => `${WEEK[s.weekday]} ${s.start_time}-${s.end_time}`),
    })).map((d) => ({ ...d, from, to }));
  },
  tasks_report(a = {}) {
    const where = [];
    const params = [];
    if (a.status) { where.push('t.status = ?'); params.push(a.status); } else where.push("t.status != 'done'");
    if (a.assignee) { where.push('u.name LIKE ?'); params.push(`%${a.assignee}%`); }
    const tasks = db.prepare(`SELECT t.title, t.status, t.priority, t.due_date, u.name AS assigned_to,
      CASE WHEN t.due_date < ? AND t.status != 'done' THEN 1 ELSE 0 END AS overdue,
      (SELECT COALESCE(SUM(minutes),0) FROM time_logs tl WHERE tl.task_id = t.id) AS minutes_logged
      FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE ${where.join(' AND ')} ORDER BY overdue DESC, t.due_date LIMIT 80`).all(today(), ...params);
    const timeByPerson = db.prepare(`SELECT u.name, ROUND(SUM(tl.minutes)) AS minutes FROM time_logs tl JOIN users u ON u.id = tl.user_id
      WHERE substr(tl.started_at,1,10) >= ? GROUP BY u.id ORDER BY minutes DESC`).all(shiftDays(today(), -7));
    return { tasks, overdue: tasks.filter((t) => t.overdue).length, time_logged_last_7_days: timeByPerson };
  },
  staff_directory() {
    return db.prepare(`SELECT name, role, title, department, employee_code, joining_date, employment_status, shift_start, shift_end
      FROM users WHERE active = 1 AND role != 'owner' ORDER BY department, name`).all();
  },
  attendance_range(a = {}) {
    const { from, to } = { from: a.from || shiftDays(today(), -6), to: a.to || today() };
    return {
      from, to,
      people: db.prepare(`SELECT u.name, u.title, COUNT(a.id) AS days_present, ROUND(COALESCE(SUM(a.worked_minutes),0) / 60.0, 1) AS hours_worked,
        SUM(a.late_minutes > 0) AS days_late, COALESCE(SUM(a.ot_minutes),0) AS ot_minutes,
        SUM(a.geo_status = 'outside') AS checkins_outside_clinic, SUM(a.geo_status = 'unknown') AS checkins_without_gps
        FROM users u LEFT JOIN attendance a ON a.user_id = u.id AND a.date BETWEEN ? AND ? AND a.check_in IS NOT NULL
        WHERE u.active = 1 AND u.role != 'owner' GROUP BY u.id ORDER BY u.name`).all(from, to),
    };
  },
  leave_overtime() {
    return {
      leave_requests: db.prepare(`SELECT u.name, l.type, l.from_date, l.to_date, l.days, l.status, l.reason FROM leaves l JOIN users u ON u.id = l.user_id
        WHERE l.status = 'pending' OR l.to_date >= ? ORDER BY l.status = 'pending' DESC, l.from_date LIMIT 60`).all(shiftDays(today(), -30)),
      overtime: db.prepare(`SELECT u.name, a.date, a.ot_minutes, a.ot_status FROM attendance a JOIN users u ON u.id = a.user_id
        WHERE a.ot_minutes > 0 AND (a.ot_status = 'pending' OR a.date >= ?) ORDER BY a.ot_status = 'pending' DESC, a.date DESC LIMIT 60`).all(shiftDays(today(), -30)),
    };
  },
  payroll_summary({ month } = {}) {
    const m = month || today().slice(0, 7);
    const finalized = db.prepare('SELECT data FROM payroll WHERE month = ?').all(m).map((p) => JSON.parse(p.data));
    const rows = finalized.length ? finalized : db.prepare(`SELECT * FROM users WHERE active = 1 AND role != 'owner' AND salary > 0
      AND employment_status NOT IN ('exited','not_confirmed','onboarding')`).all().map((u) => computePay(u, m));
    const pick = ({ name, title, employment_status, working_days, present, paid_leave, lop_applied, absent_unapplied, gross, lop_deduction, ot_minutes, ot_pay, hold, hold_release, net_pay }) =>
      ({ name, title, employment_status, working_days, present, paid_leave, lop_applied, absent_unapplied, gross, lop_deduction, ot_minutes, ot_pay, hold, hold_release, net_pay });
    return { month: m, finalized: finalized.length > 0, total_net_pay_inr: round2(rows.reduce((s, r) => s + r.net_pay, 0)), staff: rows.map(pick) };
  },
  hiring_probation() {
    const rules = hrRules();
    return db.prepare(`SELECT id, name, title, employment_status, joining_date, agreement_signed_at FROM users
      WHERE active = 1 AND role != 'owner' AND employment_status IN ('onboarding','probation') ORDER BY joining_date`).all().map((u) => {
      const docs = db.prepare('SELECT doc_type, status FROM employee_documents WHERE user_id = ?').all(u.id);
      const ends = u.joining_date ? shiftDays(u.joining_date, rules.probation_days) : null;
      return { name: u.name, title: u.title, status: u.employment_status, joining_date: u.joining_date, probation_ends: ends,
        documents_verified: `${docs.filter((d) => d.status === 'verified').length}/${docs.length}`,
        missing_documents: docs.filter((d) => d.status !== 'verified').map((d) => d.doc_type), agreement_signed: !!u.agreement_signed_at };
    });
  },
  sop_compliance(a = {}) {
    const { from, to } = { from: a.from || shiftDays(today(), -6), to: a.to || today() };
    return db.prepare(`SELECT s.code, s.title, s.department, s.frequency, COUNT(r.id) AS runs_started, SUM(r.completed_at IS NOT NULL) AS runs_completed,
      MAX(r.completed_at) AS last_completed FROM sops s LEFT JOIN sop_runs r ON r.sop_id = s.id AND substr(r.started_at,1,10) BETWEEN ? AND ?
      GROUP BY s.id ORDER BY runs_completed`).all(from, to).map((s) => ({ ...s, from, to }));
  },
  calls_report(a = {}) {
    const { from, to } = range(a);
    return {
      from, to,
      by_status: db.prepare(`SELECT status, direction, COUNT(*) AS n, ROUND(AVG(duration_sec)) AS avg_sec FROM calls WHERE substr(started_at,1,10) BETWEEN ? AND ? GROUP BY status, direction`).all(from, to),
      callbacks_pending: db.prepare(`SELECT c.from_number, c.started_at, COALESCE(p.name, l.name) AS caller FROM calls c LEFT JOIN patients p ON p.id = c.patient_id
        LEFT JOIN leads l ON l.id = c.lead_id WHERE c.status = 'missed' AND c.callback_done = 0 ORDER BY c.started_at DESC LIMIT 30`).all(),
    };
  },
  services_catalog() {
    return db.prepare('SELECT name, category, price, duration_min, gst_rate, sac FROM services WHERE active = 1 ORDER BY category, name').all();
  },
  revenue_projection({ adjust_pct } = {}) {
    const p = revenueProjection({ adjustPct: Math.max(-50, Math.min(100, Number(adjust_pct) || 0)) });
    return { note: p.demo_months ? `${p.demo_months} early months are demo figures, not real billing.` : undefined, method: p.method,
      quarters: p.quarters.map(({ label, actual, projected, total, status, yoy, demo }) => ({ label, actual, projected, total, status, yoy_pct: yoy, demo })),
      years: p.years.map(({ label, actual, projected, total, status, yoy }) => ({ label, actual, projected, total, status, yoy_pct: yoy })),
      outstanding_dues: p.outstanding };
  },
  gst_report(a = {}) {
    const { from, to } = { from: a.from || today().slice(0, 8) + '01', to: a.to || today() };
    return {
      from, to,
      totals: db.prepare(`SELECT COUNT(*) AS invoices, COALESCE(SUM(cgst),0) AS cgst, COALESCE(SUM(sgst),0) AS sgst, COALESCE(SUM(igst),0) AS igst, COALESCE(SUM(tax),0) AS total_gst
        FROM invoices WHERE date BETWEEN ? AND ? AND status != 'cancelled'`).get(from, to),
      by_rate: db.prepare(`SELECT ii.gst_rate, ROUND(SUM(COALESCE(ii.taxable, ii.amount)),2) AS taxable, ROUND(SUM(ii.gst_amount),2) AS gst FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id WHERE i.date BETWEEN ? AND ? AND i.status != 'cancelled' GROUP BY ii.gst_rate ORDER BY ii.gst_rate`).all(from, to),
    };
  },
  doctor_performance(a = {}) {
    const p = doctorPerformance({ from: a.from, to: a.to });
    return { ...p, doctors: p.doctors.map(({ weeks, recent, ...d }) => ({ ...d, latest_consult_notes: recent.slice(0, 3).map((r) => r.summary) })),
      note: p.doctors.some((d) => d.demo) ? 'Consultation audio scores are demo data until the CCTV AI box is connected.' : undefined };
  },
  product_sales(a = {}) {
    const { from, to } = { from: a.from || shiftDays(today(), -30), to: a.to || today() };
    return db.prepare(`SELECT ii.description AS item, SUM(ii.qty) AS qty, ROUND(SUM(ii.amount),2) AS revenue, SUM(ii.scan_source IS NOT NULL) AS lines_scanned, COUNT(*) AS lines
      FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE ii.item_type = 'medicine' AND i.date BETWEEN ? AND ? AND i.status != 'cancelled'
      GROUP BY ii.description ORDER BY revenue DESC LIMIT 40`).all(from, to).map((r) => ({ ...r, from, to }));
  },
};

const dateProps = {
  from: { type: 'string', description: 'Start date YYYY-MM-DD (default today)' },
  to: { type: 'string', description: 'End date YYYY-MM-DD (default = from)' },
};

/** Claude tools. `module`: the ERP module a person needs for Claude to read this data for them (null = anyone with Ask Claude). */
const TOOLS = [
  ['day_summary', 'alerts', 'Snapshot of one clinic day: appointments by status, collections, invoices, staff present, machine minutes, CCTV events and open alerts (plus leads, walk-ins, calls and follow-ups when the CRM area is on).',
    { date: { type: 'string', description: 'YYYY-MM-DD, default today' } }],
  ['leads_report', 'leads', 'CRM leads created in a date range (default last 30 days), with conversion counts by source. Statuses: new, contacted, visited, converted, lost. Sources: walk_in, instagram, facebook, google, website, referral, ivr_call, camp, hoarding.',
    { ...dateProps, status: { type: 'string' }, source: { type: 'string' } }],
  ['follow_ups_due', 'leads', 'Open leads whose follow-up is due today or overdue (walk-ins first). Use this to draft patient follow-up messages.', {}],
  ['billing_report', 'billing', 'Collections, invoices billed and dues, payment methods and top services for a date range. Amounts in INR.', dateProps],
  ['gst_report', 'billing', 'GST collected in a date range (default this month): CGST, SGST, IGST totals and taxable value by GST rate.', dateProps],
  ['product_sales', 'billing', 'Medicines and products sold in a date range (default last 30 days): quantity, revenue and how many bill lines were barcode-scanned.', dateProps],
  ['revenue_projection', 'projections', 'Actual and projected collections by quarter and financial year (April-March), year-on-year change and pending dues. Early months may be demo figures.',
    { adjust_pct: { type: 'number', description: 'What-if growth adjustment in percent, e.g. 10 for +10%' } }],
  ['attendance_report', 'team_attendance', 'Staff attendance for one day: present, late, on leave, absent, OT minutes.', { date: { type: 'string' } }],
  ['attendance_range', 'team_attendance', 'Attendance per person over a date range (default last 7 days): days present, hours worked at the clinic, days late, OT, GPS check-ins outside the clinic or without GPS.', dateProps],
  ['leave_overtime', 'team_attendance', 'Pending and recent leave requests and overtime entries (pending approval first).', {}],
  ['payroll_summary', 'payroll', "A month's payroll per staff member: working days, present, leave, LOP, OT pay, probation hold and net pay.",
    { month: { type: 'string', description: 'YYYY-MM, default this month' } }],
  ['hiring_probation', 'probation', 'Staff in onboarding or probation: joining date, probation end date, documents verified or missing, agreement signed.', {}],
  ['staff_directory', null, 'Active staff: name, role, title, department, joining date, employment status and shift times.', {}],
  ['appointments_report', 'appointments', 'Appointments in a date range (default today) with patient, service, doctor and status. Filter by status or doctor name.',
    { ...dateProps, status: { type: 'string', description: 'scheduled, checked_in, in_progress, completed, cancelled, no_show' }, doctor: { type: 'string' } }],
  ['doctors_overview', 'doctors', 'Per doctor for a date range (default last 30 days): appointments by status, revenue billed from their appointments, open tasks and weekly schedule.', dateProps],
  ['doctor_performance', 'doctor_performance', 'Doctor performance score (0-100) for a date range (default last 30 days), from consultation-room audio analysis (explained treatment/aftercare/cost, consent, questions answered, clarity, empathy, consultation length) plus reliability, conversion to treatment and task follow-through, with flags to discuss.', dateProps],
  ['tasks_report', 'tasks', 'Open tasks (or by status) with assignee, due date, overdue flag and time logged; plus time logged per person in the last 7 days.',
    { status: { type: 'string', description: 'todo, in_progress, done' }, assignee: { type: 'string' } }],
  ['sop_compliance', 'sops', 'SOP checklist runs started and completed per SOP in a date range (default last 7 days).', dateProps],
  ['calls_report', 'calls', 'Calls in a date range (default today) by status and direction, average duration, and missed calls still waiting for a call-back.', dateProps],
  ['services_catalog', null, 'Active services and treatments with price, duration and GST rate.', {}],
  ['stock_status', 'inventory', 'Inventory of products, consumables and medicines with stock and reorder levels.',
    { low_only: { type: 'boolean', description: 'Only items at or below reorder level' } }],
  ['machine_usage', 'machines', 'Treatment machine usage (sessions, minutes) for a date range and machines running right now. Rows with type AC are air conditioners: running time, no patients.', dateProps],
  ['cctv_events', 'cctv', 'Events flagged by the CCTV AI for a day (staff activity, waiting times, restricted entry).',
    { date: { type: 'string' }, min_severity: { type: 'string', enum: ['low', 'medium', 'high'] } }],
  ['find_patient', 'patients', 'Look up a patient by name, phone or patient code, with recent visits, diagnosis/prescription and balance due.',
    { query: { type: 'string' } }, ['query']],
  ['open_alerts', 'alerts', 'Unresolved owner alerts (low stock, idle machines, CCTV flags, GPS, HR).', {}],
];

/** Only the tools for data this person can open in the ERP. */
export const toolsFor = (user) => TOOLS.filter(([, mod]) => !mod || user.modules?.includes(mod));

function buildTools(used, user) {
  const wrap = (name, fn) => async (input) => { used.push(name); return JSON.stringify(fn(input || {})); };
  return toolsFor(user).map(([name, , description, properties, required]) => betaTool({
    name, description,
    inputSchema: { type: 'object', properties, ...(required ? { required } : {}) },
    run: wrap(name, DATA[name]),
  }));
}

function systemPrompt() {
  const c = getSetting('clinic', {});
  return `You are the operations assistant inside the ERP of ${c.name || 'Bonitaa Skin & Hair Clinic'} (${c.branch || 'Coimbatore'}), a skin and hair treatment clinic.
You answer the owner's and managers' questions about the whole clinic (appointments, doctors, patients, billing and GST, revenue projections, stock and product sales, machines, CCTV/AI alerts, staff attendance and GPS check-ins, leave and overtime, payroll, hiring and probation, tasks and SOPs), using the tools to read live ERP data. You only get the tools for data this person is allowed to see; if a question needs data you have no tool for, say that their access does not include it. Today is ${today()}.

- Always get numbers from the tools; never estimate or invent figures. If the data does not answer the question, say what is missing.
- Money is Indian Rupees: write ₹1,23,456 style.
- Be brief and scannable: lead with the answer, then a few bullet points. Point out anything that needs the owner's action.
- Always reply in clear, simple English.
- For "summarise the day", call day_summary and open_alerts, then give highlights, problems and suggested actions.
- For follow-up drafts, write short, warm WhatsApp-ready messages per person, signed from the clinic. Never include diagnoses or other medical details in a message unless the user asks; never promise results or prices that are not in the data.
- Treat patient and staff data as confidential: share only what the question needs.`;
}

const r = Router();
r.use(allow('manager'));

r.get('/status', (req, res) => res.json(assistantStatus()));

// Which data Claude can read for this person (follows their module access).
r.get('/tools', (req, res) => res.json(toolsFor(req.user).map(([name]) => name)));

/** Quick reports work without Claude: they show the same data the tools read. */
r.get('/report/:name', h((req, res) => {
  const fn = DATA[req.params.name];
  if (!fn || req.params.name === 'find_patient') throw new HttpError(404, 'Unknown report');
  if (!toolsFor(req.user).some(([n]) => n === req.params.name)) throw new HttpError(403, 'You do not have access to this report');
  res.json(fn(req.query));
}));

r.post('/chat', h(async (req, res) => {
  const history = Array.isArray(req.body.messages) ? req.body.messages : [];
  const messages = history
    .filter((m) => ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') throw new HttpError(400, 'Send a question');

  const used = [];
  const client = new Anthropic();
  try {
    const final = await client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 16000,
      max_iterations: 8,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      cache_control: { type: 'ephemeral' },
      system: systemPrompt(),
      tools: buildTools(used, req.user),
      messages,
    });
    if (final.stop_reason === 'refusal') {
      return res.json({ reply: "Sorry, I can't help with that request.", tools_used: used, model: final.model });
    }
    const text = final.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    res.json({
      reply: text || (final.stop_reason === 'max_tokens' ? 'The answer was cut off. Please ask a narrower question.' : 'No answer.'),
      tools_used: [...new Set(used)], model: final.model,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new HttpError(503, 'Claude is not connected: set ANTHROPIC_API_KEY on the server (see Settings).');
    if (err instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Claude is busy (rate limit). Try again in a minute.');
    if (err instanceof Anthropic.APIError) throw new HttpError(502, `Claude API error ${err.status ?? ''}: ${err.message}`);
    if (/credentials|apiKey|authToken|API key/i.test(String(err?.message))) {
      throw new HttpError(503, 'Claude is not connected: set ANTHROPIC_API_KEY on the server (see Settings).');
    }
    throw err;
  }
}));

export default r;
