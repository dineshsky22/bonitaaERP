import { Router } from 'express';
import { db, tx, today, shiftDays } from '../db.js';
import { allow, isSuper, requireIntegrationKey } from '../auth.js';
import { h, HttpError } from '../util.js';
import { saveConsultAudio } from '../doctorPerformance.js';

const r = Router();

/** Doctors with schedule, today's and this week's patient load, and their room camera/mic. */
r.get('/', (req, res) => {
  const t = today();
  const weekStart = shiftDays(t, -((new Date(t + 'T00:00:00').getDay() + 6) % 7)); // Monday
  const doctors = db.prepare(`SELECT id, name, title, specialization, phone, reports_to FROM users WHERE role = 'doctor' AND active = 1 ORDER BY name`).all();
  res.json(doctors.map((d) => {
    const load = (from, to) => db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status IN ('scheduled','checked_in') THEN 1 ELSE 0 END) AS pending
      FROM appointments WHERE doctor_id = ? AND date BETWEEN ? AND ? AND status NOT IN ('cancelled','no_show')`).get(d.id, from, to);
    const week = [];
    for (let i = 0; i < 7; i++) {
      const day = shiftDays(weekStart, i);
      week.push({ day, count: db.prepare(`SELECT COUNT(*) AS n FROM appointments WHERE doctor_id = ? AND date = ? AND status NOT IN ('cancelled','no_show')`).get(d.id, day).n });
    }
    const cam = db.prepare('SELECT * FROM cameras WHERE doctor_id = ?').get(d.id);
    const showCam = cam && (isSuper(req.user) || req.user.role === 'manager' || req.user.id === d.id);
    return {
      ...d,
      schedule: db.prepare('SELECT weekday, start_time, end_time FROM doctor_schedules WHERE doctor_id = ? ORDER BY weekday, start_time').all(d.id),
      today: load(t, t), week_total: load(weekStart, shiftDays(weekStart, 6)).total, week,
      room_camera: showCam ? cam : cam ? { id: cam.id, name: cam.name, restricted: true } : null,
    };
  }));
});

/**
 * One doctor's day in one place: working hours, appointments placed in 15-minute slots, free slots to book,
 * tasks due (only for the doctor themself and managers), and a 7-day overview of booked vs free time.
 */
const SLOT = 15;
const toMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const toHM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function dayPlan(doctorId, date) {
  const weekday = new Date(date + 'T00:00:00').getDay();
  const hours = db.prepare('SELECT start_time, end_time FROM doctor_schedules WHERE doctor_id = ? AND weekday = ? ORDER BY start_time').all(doctorId, weekday);
  const appts = db.prepare(`SELECT a.id, a.time, a.status, a.reason, p.name AS patient, p.id AS patient_id, s.name AS service, COALESCE(s.duration_min, 30) AS duration_min
    FROM appointments a JOIN patients p ON p.id = a.patient_id LEFT JOIN services s ON s.id = a.service_id
    WHERE a.doctor_id = ? AND a.date = ? AND a.status NOT IN ('cancelled') ORDER BY a.time`).all(doctorId, date);
  const slots = [];
  for (const h of hours) {
    for (let m = toMin(h.start_time); m + SLOT <= toMin(h.end_time); m += SLOT) {
      const busy = appts.find((a) => a.status !== 'no_show' && toMin(a.time) <= m && m < toMin(a.time) + a.duration_min);
      slots.push({ time: toHM(m), free: !busy, appointment_id: busy?.id ?? null, starts: busy ? toMin(busy.time) === m : false });
    }
  }
  // Free windows: working hours minus booked appointments, at least one slot long.
  const busy = appts.filter((a) => a.status !== 'no_show').map((a) => [toMin(a.time), toMin(a.time) + a.duration_min]).sort((x, y) => x[0] - y[0]);
  const free_windows = [];
  for (const h of hours) {
    let cur = toMin(h.start_time);
    const end = toMin(h.end_time);
    for (const [s, e] of busy) {
      if (e <= cur || s >= end) continue;
      if (s - cur >= SLOT) free_windows.push({ from: toHM(cur), to: toHM(s), minutes: s - cur });
      cur = Math.max(cur, e);
    }
    if (end - cur >= SLOT) free_windows.push({ from: toHM(cur), to: toHM(end), minutes: end - cur });
  }
  const working = slots.length * SLOT;
  const free = slots.filter((s) => s.free).length * SLOT;
  return { hours, appointments: appts, slots, free_windows, working_min: working, free_min: free, booked_min: working - free };
}

r.get('/:id/day', (req, res) => {
  const d = db.prepare(`SELECT id, name, title, specialization FROM users WHERE id = ? AND role = 'doctor'`).get(req.params.id);
  if (!d) throw new HttpError(404, 'Doctor not found');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today();
  const plan = dayPlan(d.id, date);
  const seesTasks = isSuper(req.user) || req.user.role === 'manager' || req.user.id === d.id;
  const now = new Date();
  const nowHM = date === today() ? toHM(now.getHours() * 60 + now.getMinutes()) : null;
  const week = [];
  for (let i = 0; i < 7; i++) {
    const day = shiftDays(date, i - ((new Date(date + 'T00:00:00').getDay() + 6) % 7)); // Monday to Sunday
    const p = dayPlan(d.id, day);
    week.push({ date: day, working_min: p.working_min, booked_min: p.booked_min, free_min: p.free_min, appointments: p.appointments.length });
  }
  res.json({
    doctor: d, date, now: nowHM, slot_min: SLOT, ...plan, week,
    tasks: seesTasks ? db.prepare(`SELECT t.id, t.title, t.priority, t.status, t.due_date, p.name AS patient FROM tasks t LEFT JOIN patients p ON p.id = t.patient_id
      WHERE t.assigned_to = ? AND t.status != 'done' AND (t.due_date IS NULL OR t.due_date <= ?) ORDER BY t.due_date IS NULL, t.due_date, t.priority = 'high' DESC LIMIT 30`).all(d.id, date) : null,
  });
});

/** CCTV / AI box: one summary per consultation (scores only, no recording or transcript). */
export const consultAudioWebhook = Router();
consultAudioWebhook.post('/', requireIntegrationKey, h((req, res) => res.status(201).json(saveConsultAudio(req.body || {}))));

r.put('/:id/schedule', allow('manager'), h((req, res) => {
  const doc = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'doctor'`).get(req.params.id);
  if (!doc) throw new HttpError(404, 'Doctor not found');
  const slots = Array.isArray(req.body.schedule) ? req.body.schedule : [];
  for (const s of slots) {
    if (!(s.weekday >= 0 && s.weekday <= 6) || !/^\d\d:\d\d$/.test(s.start_time) || !/^\d\d:\d\d$/.test(s.end_time) || s.end_time <= s.start_time) {
      throw new HttpError(400, 'Each slot needs a weekday and a valid start/end time');
    }
  }
  tx(() => {
    db.prepare('DELETE FROM doctor_schedules WHERE doctor_id = ?').run(doc.id);
    const ins = db.prepare('INSERT INTO doctor_schedules (doctor_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)');
    for (const s of slots) ins.run(doc.id, s.weekday, s.start_time, s.end_time);
  });
  res.json({ ok: true });
}));

export default r;
