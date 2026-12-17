import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { SUPER, apiCovered, effectiveModules, moduleBased } from './modules.js';

/** Signs the login tokens. Without JWT_SECRET, each installation makes its own random secret once and keeps it in its database. */
function ownSecret() {
  let secret = getSetting('jwt_secret');
  if (!secret) { secret = randomBytes(48).toString('hex'); setSetting('jwt_secret', secret); }
  return secret;
}
export const JWT_SECRET = process.env.JWT_SECRET || ownSecret();

/** Roles that may do everything. */
export { SUPER };
/** Common role groups. */
export const G = {
  mgmt: ['manager'],
  frontDesk: ['manager', 'receptionist', 'sales'],
  hrAdmin: ['manager'],
  clinical: ['manager', 'doctor', 'staff'],
};

export function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, name, email, role, title, department, specialization, active, can_login, access FROM users WHERE id = ?')
      .get(payload.id);
    if (!user || !user.active || !user.can_login) return res.status(401).json({ error: 'Account disabled or missing' });
    const { access, can_login, ...rest } = user;
    req.user = { ...rest, custom_access: moduleBased(user), modules: effectiveModules(user) };
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

export const isSuper = (user) => SUPER.includes(user.role);

/**
 * Allow only the listed roles. Owner and admin are always allowed.
 * A user with custom access, or with a role the admin created or changed, is allowed instead when one of their modules covers this API path.
 * allow() with no roles stays owner/admin only (deletes, settings, finalising payroll...).
 */
export function allow(...roles) {
  return (req, res, next) => {
    if (isSuper(req.user)) return next();
    const ok = req.user.custom_access
      ? roles.length > 0 && apiCovered(req.user.modules, (req.baseUrl + req.path).replace(/^\/api/, ''))
      : roles.includes(req.user.role);
    if (ok) return next();
    return res.status(403).json({ error: 'You do not have permission for this action' });
  };
}

/** For machine-to-machine webhooks (CCTV AI, IVR provider): header x-api-key must match the integration key. */
export function requireIntegrationKey(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.key;
  const expected = process.env.INTEGRATION_KEY || getSetting('integration_key');
  if (!expected || key !== expected) return res.status(401).json({ error: 'Invalid integration key' });
  next();
}
