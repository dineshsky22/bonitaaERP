import { Router } from 'express';
import { db, nowLocal, today } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError, round2 } from '../util.js';

const r = Router();
const minutesBetween = (a, b) => round2((new Date(b.replace(' ', 'T')) - new Date(a.replace(' ', 'T'))) / 60000);
const OPEN_MINUTES = 8 * 60; // clinic hours used for utilisation %

const SESSION_SELECT = `
  SELECT s.*, m.name AS machine_name, m.kind AS machine_kind, p.name AS patient_name, p.code AS patient_code, u.name AS operator_name, sv.name AS service_name
  FROM machine_sessions s JOIN machines m ON m.id = s.machine_id
  LEFT JOIN patients p ON p.id = s.patient_id LEFT JOIN users u ON u.id = s.operator_id LEFT JOIN services sv ON sv.id = s.service_id`;

r.get('/', (req, res) => {
  const date = req.query.date || today();
  const machines = db.prepare('SELECT * FROM machines WHERE active = 1 ORDER BY name').all();
  res.json(machines.map((m) => {
    const running = db.prepare(`${SESSION_SELECT} WHERE s.machine_id = ? AND s.ended_at IS NULL`).get(m.id) || null;
    const day = db.prepare(`SELECT COUNT(*) AS sessions, COALESCE(SUM(minutes),0) AS minutes FROM machine_sessions
      WHERE machine_id = ? AND substr(started_at,1,10) = ? AND ended_at IS NOT NULL`).get(m.id, date);
    // An AC runs for hours, so today's figure includes the time it has been on since midnight (or since it was switched on).
    if (m.kind === 'ac' && running && date === today()) {
      const since = running.started_at.slice(0, 10) === date ? running.started_at : `${date} 00:00:00`;
      day.minutes += minutesBetween(since, nowLocal());
    }
    const last = db.prepare('SELECT MAX(COALESCE(ended_at, started_at)) AS t FROM machine_sessions WHERE machine_id = ?').get(m.id).t;
    return { ...m, running, sessions_today: day.sessions, minutes_today: round2(day.minutes),
      utilisation: round2((day.minutes / OPEN_MINUTES) * 100), last_used: last };
  }));
});

/** Daily usage report per machine for a date range, plus the session log. */
r.get('/report', (req, res) => {
  const from = req.query.from || today();
  const to = req.query.to || from;
  const perMachine = db.prepare(`
    SELECT m.id, m.name, m.type, m.kind, m.room, COUNT(s.id) AS sessions, COALESCE(SUM(s.minutes),0) AS minutes,
      COALESCE(AVG(s.minutes),0) AS avg_minutes, COUNT(DISTINCT s.patient_id) AS patients
    FROM machines m LEFT JOIN machine_sessions s ON s.machine_id = m.id AND s.ended_at IS NOT NULL
      AND substr(s.started_at,1,10) BETWEEN ? AND ?
    WHERE m.active = 1 GROUP BY m.id ORDER BY minutes DESC`).all(from, to)
    .map((x) => ({ ...x, minutes: round2(x.minutes), avg_minutes: round2(x.avg_minutes) }));
  const daily = db.prepare(`SELECT substr(started_at,1,10) AS day, machine_id, SUM(minutes) AS minutes, COUNT(*) AS sessions
    FROM machine_sessions WHERE ended_at IS NOT NULL AND substr(started_at,1,10) BETWEEN ? AND ? GROUP BY day, machine_id ORDER BY day`).all(from, to);
  const sessions = db.prepare(`${SESSION_SELECT} WHERE substr(s.started_at,1,10) BETWEEN ? AND ? ORDER BY s.started_at DESC LIMIT 300`).all(from, to);
  res.json({ from, to, perMachine, daily, sessions });
});

r.post('/', allow('manager'), h((req, res) => {
  required(req.body, ['name']);
  const ac = req.body.kind === 'ac';
  const info = db.prepare('INSERT INTO machines (name, type, room, default_minutes, kind) VALUES (?, ?, ?, ?, ?)')
    .run(String(req.body.name).trim(), ac ? 'AC' : req.body.type || null, req.body.room || null, Number(req.body.default_minutes) || 10, ac ? 'ac' : 'machine');
  res.status(201).json(db.prepare('SELECT * FROM machines WHERE id = ?').get(info.lastInsertRowid));
}));

r.put('/:id', allow('manager'), h((req, res) => {
  const data = pick(req.body, ['name', 'type', 'room', 'default_minutes', 'active']);
  if (data.active !== undefined) data.active = data.active ? 1 : 0;
  if (data.active === 0 && db.prepare('SELECT id FROM machine_sessions WHERE machine_id = ? AND ended_at IS NULL').get(req.params.id)) {
    throw new HttpError(400, 'This is running now. Stop it before removing it.');
  }
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE machines SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  res.json(db.prepare('SELECT * FROM machines WHERE id = ?').get(req.params.id));
}));

/** Start: one running session per machine. */
r.post('/:id/start', allow('doctor', 'staff', 'manager', 'receptionist'), h((req, res) => {
  const m = db.prepare('SELECT * FROM machines WHERE id = ? AND active = 1').get(req.params.id);
  if (!m) throw new HttpError(404, 'Machine not found');
  if (db.prepare('SELECT id FROM machine_sessions WHERE machine_id = ? AND ended_at IS NULL').get(m.id)) {
    throw new HttpError(409, m.kind === 'ac' ? `${m.name} is already on` : `${m.name} is already running. Stop the current session first.`);
  }
  const info = db.prepare(`INSERT INTO machine_sessions (machine_id, patient_id, operator_id, service_id, planned_minutes, started_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(m.id, req.body.patient_id || null, req.body.operator_id || req.user.id, req.body.service_id || null,
    m.kind === 'ac' ? null : Number(req.body.planned_minutes) || m.default_minutes, nowLocal(), req.body.notes || null);
  db.prepare(`UPDATE alerts SET resolved_at = ? WHERE key = ? AND resolved_at IS NULL`).run(nowLocal(), `machine_idle:${m.id}:${today()}`);
  res.status(201).json(db.prepare(`${SESSION_SELECT} WHERE s.id = ?`).get(info.lastInsertRowid));
}));

r.post('/:id/stop', allow('doctor', 'staff', 'manager', 'receptionist'), h((req, res) => {
  const s = db.prepare('SELECT * FROM machine_sessions WHERE machine_id = ? AND ended_at IS NULL').get(req.params.id);
  if (!s) throw new HttpError(400, 'No session is running on this machine');
  const end = nowLocal();
  db.prepare('UPDATE machine_sessions SET ended_at = ?, minutes = ?, notes = COALESCE(?, notes) WHERE id = ?')
    .run(end, minutesBetween(s.started_at, end), req.body.notes || null, s.id);
  res.json(db.prepare(`${SESSION_SELECT} WHERE s.id = ?`).get(s.id));
}));

export default r;
