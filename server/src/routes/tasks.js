import { Router } from 'express';
import { db, tx, nowLocal, today } from '../db.js';
import { isSuper } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';

const r = Router();
const canManage = (u) => isSuper(u) || u.role === 'manager';

const SELECT = `
  SELECT t.*, a.name AS assigned_name, c.name AS created_by_name, p.name AS patient_name, p.code AS patient_code,
    COALESCE((SELECT SUM(minutes) FROM time_logs tl WHERE tl.task_id = t.id AND tl.minutes IS NOT NULL), 0) AS logged_minutes,
    (SELECT started_at FROM time_logs tl WHERE tl.task_id = t.id AND tl.ended_at IS NULL LIMIT 1) AS running_since
  FROM tasks t
  LEFT JOIN users a ON a.id = t.assigned_to
  LEFT JOIN users c ON c.id = t.created_by
  LEFT JOIN patients p ON p.id = t.patient_id`;

const minutesBetween = (a, b) => Math.max(1, Math.round((new Date(b.replace(' ', 'T')) - new Date(a.replace(' ', 'T'))) / 60000));

/** Stop whatever timer the user has running. */
function stopRunning(userId) {
  const running = db.prepare('SELECT * FROM time_logs WHERE user_id = ? AND ended_at IS NULL').all(userId);
  const end = nowLocal();
  for (const t of running) {
    db.prepare('UPDATE time_logs SET ended_at = ?, minutes = ? WHERE id = ?').run(end, minutesBetween(t.started_at, end), t.id);
  }
}

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  const scope = req.query.scope || (canManage(req.user) ? 'all' : 'mine');
  if (scope === 'mine' || !canManage(req.user)) { where.push('(t.assigned_to = ? OR t.created_by = ?)'); params.push(req.user.id, req.user.id); }
  if (req.query.assigned_to && canManage(req.user)) { where.push('t.assigned_to = ?'); params.push(req.query.assigned_to); }
  if (req.query.patient_id) { where.push('t.patient_id = ?'); params.push(req.query.patient_id); }
  if (req.query.status) { where.push('t.status = ?'); params.push(req.query.status); }
  res.json(db.prepare(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
             CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, t.due_date IS NULL, t.due_date LIMIT 500`).all(...params));
});

r.get('/timer', (req, res) => {
  res.json(db.prepare(`SELECT tl.*, t.title AS task_title FROM time_logs tl LEFT JOIN tasks t ON t.id = tl.task_id
    WHERE tl.user_id = ? AND tl.ended_at IS NULL`).get(req.user.id) || null);
});

/** Time report: minutes per staff member per day (and per patient) for a date range. */
r.get('/time-report', (req, res) => {
  const from = req.query.from || today();
  const to = req.query.to || from;
  const mineOnly = !canManage(req.user);
  const filter = mineOnly ? 'AND tl.user_id = ?' : '';
  const params = mineOnly ? [from, to, req.user.id] : [from, to];
  const byStaff = db.prepare(`
    SELECT u.id, u.name, u.title, SUM(tl.minutes) AS minutes, COUNT(*) AS entries, COUNT(DISTINCT tl.patient_id) AS patients
    FROM time_logs tl JOIN users u ON u.id = tl.user_id
    WHERE substr(tl.started_at,1,10) BETWEEN ? AND ? AND tl.minutes IS NOT NULL ${filter}
    GROUP BY u.id ORDER BY minutes DESC`).all(...params);
  const entries = db.prepare(`
    SELECT tl.*, u.name AS user_name, t.title AS task_title, p.name AS patient_name
    FROM time_logs tl JOIN users u ON u.id = tl.user_id LEFT JOIN tasks t ON t.id = tl.task_id LEFT JOIN patients p ON p.id = tl.patient_id
    WHERE substr(tl.started_at,1,10) BETWEEN ? AND ? ${filter}
    ORDER BY tl.started_at DESC LIMIT 300`).all(...params);
  res.json({ from, to, byStaff, entries });
});

r.post('/', h((req, res) => {
  required(req.body, ['title']);
  let assignee = req.body.assigned_to || req.user.id;
  if (Number(assignee) !== req.user.id && !canManage(req.user) && req.user.role !== 'doctor') {
    throw new HttpError(403, 'Only managers can assign tasks to others');
  }
  const info = db.prepare(`INSERT INTO tasks (title, description, assigned_to, created_by, patient_id, due_date, priority) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(req.body.title, req.body.description || null, assignee, req.user.id, req.body.patient_id || null,
      req.body.due_date || null, ['high', 'medium', 'low'].includes(req.body.priority) ? req.body.priority : 'medium');
  res.status(201).json(db.prepare(`${SELECT} WHERE t.id = ?`).get(info.lastInsertRowid));
}));

r.put('/:id', h((req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) throw new HttpError(404, 'Task not found');
  if (!canManage(req.user) && task.assigned_to !== req.user.id && task.created_by !== req.user.id) throw new HttpError(403, 'Not your task');
  const data = pick(req.body, ['title', 'description', 'assigned_to', 'patient_id', 'due_date', 'priority', 'status']);
  if (data.status === 'done' && task.status !== 'done') {
    data.completed_at = nowLocal();
    stopRunningForTask(task.id);
  }
  if (data.status && data.status !== 'done') data.completed_at = null;
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE tasks SET ${sql} WHERE id = ?`).run(...values, task.id);
  }
  res.json(db.prepare(`${SELECT} WHERE t.id = ?`).get(task.id));
}));

function stopRunningForTask(taskId) {
  const end = nowLocal();
  for (const t of db.prepare('SELECT * FROM time_logs WHERE task_id = ? AND ended_at IS NULL').all(taskId)) {
    db.prepare('UPDATE time_logs SET ended_at = ?, minutes = ? WHERE id = ?').run(end, minutesBetween(t.started_at, end), t.id);
  }
}

/** Start the timer on a task (stops any other running timer of this user). */
r.post('/:id/start', h((req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) throw new HttpError(404, 'Task not found');
  tx(() => {
    stopRunning(req.user.id);
    db.prepare('INSERT INTO time_logs (task_id, user_id, patient_id, started_at) VALUES (?, ?, ?, ?)')
      .run(task.id, req.user.id, task.patient_id, nowLocal());
    if (task.status === 'todo') db.prepare(`UPDATE tasks SET status = 'in_progress' WHERE id = ?`).run(task.id);
  });
  res.json(db.prepare(`${SELECT} WHERE t.id = ?`).get(task.id));
}));

r.post('/timer/stop', h((req, res) => {
  stopRunning(req.user.id);
  res.json({ ok: true });
}));

/** Manual time entry (e.g. forgot to start the timer). */
r.post('/time', h((req, res) => {
  required(req.body, ['minutes']);
  const minutes = Math.round(Number(req.body.minutes));
  if (!(minutes > 0 && minutes <= 720)) throw new HttpError(400, 'Minutes must be between 1 and 720');
  const date = req.body.date || today();
  const start = `${date} ${req.body.start_time || '10:00'}:00`;
  db.prepare('INSERT INTO time_logs (task_id, user_id, patient_id, started_at, ended_at, minutes, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(req.body.task_id || null, req.user.id, req.body.patient_id || null, start, start, minutes, req.body.note || null);
  res.status(201).json({ ok: true });
}));

r.delete('/:id', h((req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) throw new HttpError(404, 'Task not found');
  if (!canManage(req.user) && task.created_by !== req.user.id) throw new HttpError(403, 'Only the creator or a manager can delete');
  db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  res.json({ ok: true });
}));

export default r;
