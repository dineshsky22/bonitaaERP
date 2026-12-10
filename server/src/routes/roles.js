import { Router } from 'express';
import { db } from '../db.js';
import { allow } from '../auth.js';
import { h, required, HttpError } from '../util.js';
import { SUPER, cleanModuleList, listRoles, roleKeyFrom } from '../modules.js';

/**
 * Roles & access (owner / admin only). Everyone can read the list through GET /api/auth/roles.
 * A role is a named set of modules. Staff get a role; the admin can still tick extra modules per person.
 */
const r = Router();
r.use(allow());

const find = (key) => listRoles().find((x) => x.key === key);
const cleanLabel = (v) => {
  const label = String(v ?? '').trim();
  if (label.length < 2 || label.length > 40) throw new HttpError(400, 'Role name must be 2 to 40 characters');
  return label;
};
const labelTaken = (label, exceptKey) =>
  db.prepare('SELECT key FROM roles WHERE lower(label) = lower(?) AND key != ?').get(label, exceptKey || '');

r.get('/', (req, res) => res.json(listRoles()));

r.post('/', h((req, res) => {
  required(req.body, ['label']);
  const label = cleanLabel(req.body.label);
  if (labelTaken(label)) throw new HttpError(400, 'A role with this name already exists');
  if (!Array.isArray(req.body.modules)) throw new HttpError(400, 'Choose the modules this role can open');
  const base = roleKeyFrom(label) || 'role';
  let key = base;
  for (let i = 2; db.prepare('SELECT 1 FROM roles WHERE key = ?').get(key); i++) key = `${base}_${i}`;
  db.prepare('INSERT INTO roles (key, label, description, modules, system, sort) VALUES (?, ?, ?, ?, 0, 100)')
    .run(key, label, String(req.body.description || '').trim() || null, cleanModuleList(req.body.modules));
  res.status(201).json(find(key));
}));

r.put('/:key', h((req, res) => {
  const role = find(req.params.key);
  if (!role) throw new HttpError(404, 'Role not found');
  if (SUPER.includes(role.key)) throw new HttpError(400, `${role.label} always has full access and cannot be changed`);
  const sets = [];
  const params = [];
  if ('label' in req.body) {
    const label = cleanLabel(req.body.label);
    if (labelTaken(label, role.key)) throw new HttpError(400, 'A role with this name already exists');
    sets.push('label = ?'); params.push(label);
  }
  if ('description' in req.body) { sets.push('description = ?'); params.push(String(req.body.description || '').trim() || null); }
  if (req.body.reset === true) {
    if (!role.system) throw new HttpError(400, 'Only built-in roles have defaults to go back to');
    sets.push('modules = NULL');
  } else if ('modules' in req.body) {
    if (!Array.isArray(req.body.modules)) throw new HttpError(400, 'modules must be a list');
    sets.push('modules = ?'); params.push(cleanModuleList(req.body.modules));
  }
  if (sets.length) db.prepare(`UPDATE roles SET ${sets.join(', ')} WHERE key = ?`).run(...params, role.key);
  res.json(find(role.key));
}));

r.delete('/:key', h((req, res) => {
  const role = find(req.params.key);
  if (!role) throw new HttpError(404, 'Role not found');
  if (role.system) throw new HttpError(400, 'Built-in roles cannot be deleted');
  const n = db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = ?').get(role.key).n;
  if (n) throw new HttpError(400, `${n} staff member(s) still have this role. Move them to another role first.`);
  db.prepare('DELETE FROM roles WHERE key = ?').run(role.key);
  res.json({ ok: true });
}));

export default r;
