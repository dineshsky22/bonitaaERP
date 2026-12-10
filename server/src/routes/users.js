import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db, today } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';
import { ensureDocChecklist } from './hr.js';
import { cleanAccess, roleExists } from '../modules.js';

const r = Router();
const COLS = `id, name, email, role, title, department, reports_to, specialization, phone, employee_code,
  joining_date, salary, employment_status, probation_decision, probation_decision_at, agreement_signed_at,
  shift_start, shift_end, active, access, created_at`;
const EDITABLE = ['name', 'email', 'role', 'title', 'department', 'reports_to', 'specialization', 'phone',
  'employee_code', 'joining_date', 'salary', 'employment_status', 'shift_start', 'shift_end', 'active'];

// Any logged-in user: active doctors (booking) and the staff directory (org chart, task assignment).
r.get('/doctors', (req, res) => {
  res.json(db.prepare(`SELECT id, name, specialization, title FROM users WHERE role = 'doctor' AND active = 1 ORDER BY name`).all());
});
r.get('/directory', (req, res) => {
  res.json(db.prepare(`SELECT id, name, role, title, department, reports_to, specialization, phone, employment_status
    FROM users WHERE active = 1 ORDER BY name`).all());
});

r.get('/', allow('manager'), (req, res) => {
  res.json(db.prepare(`SELECT ${COLS} FROM users ORDER BY active DESC, department, name`).all());
});

r.post('/', allow(), h((req, res) => {
  required(req.body, ['name', 'email', 'password', 'role']);
  if (!roleExists(req.body.role)) throw new HttpError(400, 'Invalid role');
  if (String(req.body.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  const email = String(req.body.email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'This login ID is already in use');
  const data = pick(req.body, EDITABLE);
  data.email = email;
  data.password_hash = bcrypt.hashSync(req.body.password, 10);
  const access = cleanAccess(req.body.access);
  if (access === undefined) throw new HttpError(400, 'Access must be a list of modules');
  if (access !== null) data.access = access;
  if (!data.joining_date) data.joining_date = today();
  if (!data.employment_status) data.employment_status = 'onboarding';
  const keys = Object.keys(data);
  const info = db.prepare(`INSERT INTO users (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
    .run(...keys.map((k) => data[k]));
  const id = Number(info.lastInsertRowid);
  if (!data.employee_code) db.prepare('UPDATE users SET employee_code = ? WHERE id = ?').run(`BON${String(id).padStart(3, '0')}`, id);
  ensureDocChecklist(id);
  res.status(201).json(db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id));
}));

r.put('/:id', allow(), h((req, res) => {
  const id = Number(req.params.id);
  const data = pick(req.body, EDITABLE);
  if (data.role && !roleExists(data.role)) throw new HttpError(400, 'Invalid role');
  if (data.email) data.email = String(data.email).trim().toLowerCase();
  if (data.email && db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(data.email, id)) throw new HttpError(409, 'This login ID is already in use');
  if ('access' in req.body) {
    const access = cleanAccess(req.body.access);
    if (access === undefined) throw new HttpError(400, 'Access must be a list of modules');
    if (id === req.user.id && access !== null) throw new HttpError(400, 'You cannot limit your own access');
    data.access = access;
  }
  if (data.active !== undefined) data.active = data.active ? 1 : 0;
  if (data.reports_to !== undefined && Number(data.reports_to) === id) throw new HttpError(400, 'A person cannot report to themselves');
  if (id === req.user.id && (data.active === 0 || (data.role && data.role !== req.user.role))) {
    throw new HttpError(400, 'You cannot disable or change the role of your own account');
  }
  if (req.body.password) {
    if (String(req.body.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    data.password_hash = bcrypt.hashSync(req.body.password, 10);
  }
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE users SET ${sql} WHERE id = ?`).run(...values, id);
  }
  const user = db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id);
  if (!user) throw new HttpError(404, 'User not found');
  res.json(user);
}));

export default r;
