import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { db, today } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';
import { ensureDocChecklist } from './hr.js';
import { cleanAccess, roleExists } from '../modules.js';

const r = Router();
const COLS = `id, name, email, role, title, department, reports_to, specialization, phone, employee_code,
  joining_date, salary, employment_status, probation_decision, probation_decision_at, agreement_signed_at,
  shift_start, shift_end, active, can_login, access, created_at`;
/**
 * Staff and logins are separate: a person can be on the staff list without being able to sign in (can_login = 0).
 * The login ID column must be unique and filled, so someone who never had a login gets a hidden placeholder there.
 */
const NO_LOGIN = 'nologin:';
const out = (u) => u && { ...u, email: u.email.startsWith(NO_LOGIN) ? null : u.email };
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
  res.json(db.prepare(`SELECT ${COLS} FROM users ORDER BY active DESC, department, name`).all().map(out));
});

function cleanLoginId(value) {
  const id = String(value).trim().toLowerCase();
  if (!id || id.startsWith(NO_LOGIN)) throw new HttpError(400, 'Enter a valid login ID');
  return id;
}

r.post('/', allow(), h((req, res) => {
  required(req.body, ['name']);
  const data = pick(req.body, EDITABLE);
  data.role = data.role || 'staff';
  if (!roleExists(data.role)) throw new HttpError(400, 'Invalid role');
  if (req.body.email) {
    required(req.body, ['password']);
    if (String(req.body.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    data.email = cleanLoginId(req.body.email);
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(data.email)) throw new HttpError(409, 'This login ID is already in use');
    data.password_hash = bcrypt.hashSync(req.body.password, 10);
    data.can_login = 1;
  } else {
    data.email = NO_LOGIN + randomUUID();
    data.password_hash = '!'; // matches no password
    data.can_login = 0;
  }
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
  res.status(201).json(out(db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id)));
}));

r.put('/:id', allow(), h((req, res) => {
  const id = Number(req.params.id);
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!current) throw new HttpError(404, 'User not found');
  const data = pick(req.body, EDITABLE);
  if (!data.email) delete data.email; // a blank login ID never wipes the stored one
  if (data.role && !roleExists(data.role)) throw new HttpError(400, 'Invalid role');
  if (data.email) data.email = cleanLoginId(data.email);
  if (data.email && db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(data.email, id)) throw new HttpError(409, 'This login ID is already in use');
  if ('access' in req.body) {
    const access = cleanAccess(req.body.access);
    if (access === undefined) throw new HttpError(400, 'Access must be a list of modules');
    if (id === req.user.id && access !== null) throw new HttpError(400, 'You cannot limit your own access');
    data.access = access;
  }
  if (data.active !== undefined) data.active = data.active ? 1 : 0;
  if (req.body.can_login !== undefined) {
    data.can_login = req.body.can_login ? 1 : 0;
    if (!data.can_login && id === req.user.id) throw new HttpError(400, 'You cannot remove your own login');
    if (data.can_login && !current.can_login) {
      if ((data.email || current.email).startsWith(NO_LOGIN)) throw new HttpError(400, 'Enter a login ID');
      if (!req.body.password) throw new HttpError(400, 'Set a password for this login');
    }
  }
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
  res.json(out(user));
}));

export default r;
