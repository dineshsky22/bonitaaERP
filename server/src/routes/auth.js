import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { signToken, requireAuth } from '../auth.js';
import { h, required, HttpError } from '../util.js';
import { enabledModules, effectiveModules, features, listRoles, moduleBased } from '../modules.js';

const r = Router();

r.post('/login', h((req, res) => {
  required(req.body, ['email', 'password']);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(req.body.email).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(req.body.password, user.password_hash)) {
    throw new HttpError(401, 'Invalid login ID or password');
  }
  if (!user.active || !user.can_login) throw new HttpError(403, 'This account has been disabled');
  const { password_hash, access, ...safe } = user;
  res.json({ token: signToken(user), user: { ...safe, custom_access: moduleBased(user), modules: effectiveModules(user) } });
}));

r.get('/me', requireAuth, (req, res) => res.json(req.user));

/** Module catalogue: drives the sidebar, page guards and the access checkboxes in Staff & logins. */
r.get('/modules', requireAuth, (req, res) => res.json(enabledModules().map(({ key, label, group, paths, roles }) => ({ key, label, group, paths, roles }))));

/** Roles with their labels and modules (for labels, the role picker and access defaults), plus feature switches. */
r.get('/roles', requireAuth, (req, res) => res.json({ roles: listRoles(), features: features() }));

r.post('/change-password', requireAuth, h((req, res) => {
  required(req.body, ['current_password', 'new_password']);
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(req.body.current_password, user.password_hash)) {
    throw new HttpError(400, 'Current password is incorrect');
  }
  if (String(req.body.new_password).length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(req.body.new_password, 10), req.user.id);
  res.json({ ok: true });
}));

export default r;
