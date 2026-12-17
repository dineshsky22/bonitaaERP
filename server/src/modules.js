import { db, getSetting } from './db.js';

/**
 * ERP modules that the admin can switch on or off per user.
 *
 * paths: client pages the module opens. api: API prefixes (under /api) the module's pages need.
 * roles: who gets it by default when a user has no custom access ('*' = everyone).
 *
 * Not listed (always available): Dashboard, own attendance / leave, own check-in.
 * Not grantable (owner and admin only): Staff & logins, Settings, and delete / finalise actions.
 */
const FRONT = ['manager', 'receptionist', 'sales'];
const ALL = '*';

export const MODULES = [
  { key: 'assistant', label: 'Bonitaa AI', group: 'Overview', paths: ['/assistant'], api: ['/assistant'], roles: ['manager'] },
  { key: 'alerts', label: 'Owner alerts', group: 'Overview', paths: ['/alerts'], api: ['/alerts'], roles: ['manager'] },
  { key: 'cctv', label: 'CCTV & AI monitor', group: 'Overview', paths: ['/cctv'], api: ['/monitoring'], roles: ['manager'] },

  { key: 'walkins', label: 'Walk-ins', group: 'Front desk', paths: ['/walk-ins'], api: ['/leads', '/patients', '/appointments'], roles: FRONT },
  { key: 'leads', label: 'Leads (CRM)', group: 'Front desk', paths: ['/leads'], api: ['/leads', '/patients'], roles: FRONT },
  { key: 'calls', label: 'Calls & IVR', group: 'Front desk', paths: ['/calls'], api: ['/calls', '/leads'], roles: FRONT },
  { key: 'appointments', label: 'Appointments', group: 'Front desk', paths: ['/appointments'], api: ['/appointments', '/patients'], roles: ALL },
  { key: 'patients', label: 'Patients', group: 'Front desk', paths: ['/patients'], api: ['/patients'], roles: ALL },

  { key: 'doctor_performance', label: 'Doctor performance', group: 'Clinic operations', paths: ['/doctors/performance'], api: ['/reports/doctor-performance'], roles: ['manager'] },
  { key: 'doctors', label: 'Doctors', group: 'Clinic operations', paths: ['/doctors'], api: ['/doctors'], roles: ALL },
  { key: 'machines', label: 'Machine usage', group: 'Clinic operations', paths: ['/machines'], api: ['/machines'], roles: ALL },
  { key: 'inventory', label: 'Inventory & barcodes', group: 'Clinic operations', paths: ['/inventory'], api: ['/medicines'], roles: ALL },
  { key: 'services', label: 'Services', group: 'Clinic operations', paths: ['/services'], api: ['/services'], roles: ALL },
  { key: 'sops', label: 'SOPs & checklists', group: 'Clinic operations', paths: ['/sops'], api: ['/sops'], roles: ALL },

  { key: 'billing', label: 'Billing', group: 'Admin & finance', paths: ['/billing'], api: ['/invoices', '/patients'], roles: ['receptionist', 'pharmacist', 'manager'] },
  { key: 'expenses', label: 'Expenses (how we spend)', group: 'Admin & finance', paths: ['/expenses'], api: ['/expenses'], roles: ['manager'] },
  { key: 'projections', label: 'Revenue projections', group: 'Admin & finance', paths: ['/reports/projections'], api: ['/reports/projections'], roles: ['manager'] },
  { key: 'tasks', label: 'Tasks & time', group: 'Admin & finance', paths: ['/tasks'], api: ['/tasks'], roles: ALL },
  { key: 'team_attendance', label: 'Team attendance, leave & OT approval', group: 'Admin & finance', paths: ['/hr/attendance'], api: ['/hr/attendance', '/hr/leaves', '/hr/overtime'], roles: ['manager'] },
  { key: 'payroll', label: 'Payroll', group: 'Admin & finance', paths: ['/hr/payroll'], api: ['/hr/payroll'], roles: ['manager'] },
  { key: 'hiring', label: 'Hiring checklist', group: 'Admin & finance', paths: ['/hr/hiring'], api: ['/hr/hiring', '/hr/docs'], roles: ['manager'] },
  { key: 'probation', label: 'Probation', group: 'Admin & finance', paths: ['/hr/probation'], api: ['/hr/probation'], roles: ['manager'] },

  { key: 'org', label: 'Org chart & module map', group: 'Company', paths: ['/org-chart', '/module-map'], api: [], roles: ALL },
];


export const MODULE_KEYS = MODULES.map((m) => m.key);
export const SUPER = ['owner', 'admin'];

// ---------------------------------------------------------------- Feature switches
/**
 * Whole areas that can be switched off for the clinic with one setting. The code stays;
 * a switched-off area is hidden from every menu, access picker, report and API.
 * CRM is off by default: Bonitaa runs its CRM as a separate product.
 */
export const FEATURES = {
  crm: { label: 'CRM: walk-ins, leads, calls & IVR', modules: ['walkins', 'leads', 'calls'] },
};
export const DEFAULT_FEATURES = { crm: false };
export const features = () => ({ ...DEFAULT_FEATURES, ...getSetting('features', {}) });
export const featureOn = (name) => !!features()[name];
const offKeys = () => { const f = features(); return Object.entries(FEATURES).filter(([k]) => !f[k]).flatMap(([, v]) => v.modules); };
export const enabledModules = () => { const off = offKeys(); return MODULES.filter((m) => !off.includes(m.key)); };
export const enabledKeys = () => enabledModules().map((m) => m.key);
const onlyEnabled = (list) => { const on = enabledKeys(); return list.filter((k) => on.includes(k)); };

// ---------------------------------------------------------------- Roles
/**
 * Roles live in the `roles` table so the admin can add new ones and change what each opens.
 * Built-in roles keep their key (code checks like allow('manager') rely on it) and cannot be deleted.
 * Owner and Admin always have full access and cannot be edited.
 */
export const BUILTIN_ROLES = [
  ['owner', 'Owner', 'Clinic owner. Full access.'],
  ['admin', 'Admin & Finance', 'Runs the ERP: staff & logins, settings, billing. Full access.'],
  ['manager', 'Manager', 'Day-to-day clinic manager.'],
  ['doctor', 'Doctor', 'Sees own appointments, patients and schedule.'],
  ['receptionist', 'Front desk', 'Appointments, patients and billing.'],
  ['pharmacist', 'Pharmacist', 'Inventory and product billing.'],
  ['sales', 'Sales', 'Sales team.'],
  ['staff', 'Staff', 'Therapists and support staff.'],
];
const BUILTIN_KEYS = BUILTIN_ROLES.map(([k]) => k);

/** Module list a built-in role gets when the admin has not changed it. */
const builtinDefaults = (role) =>
  SUPER.includes(role) ? MODULE_KEYS : MODULES.filter((m) => m.roles === ALL || m.roles.includes(role)).map((m) => m.key);

const parseList = (raw) => {
  if (raw == null || raw === '') return null;
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter((k) => MODULE_KEYS.includes(k)) : null; } catch { return null; }
};

export function seedRoles() {
  const ins = db.prepare('INSERT OR IGNORE INTO roles (key, label, description, system, sort) VALUES (?, ?, ?, 1, ?)');
  BUILTIN_ROLES.forEach(([k, label, d], i) => ins.run(k, label, d, i));
}

const roleRow = (key) => db.prepare('SELECT * FROM roles WHERE key = ?').get(key);
export const roleExists = (key) => !!roleRow(key);

/** A role's modules: the admin's ticked list, or the built-in default. Switched-off areas are removed. */
export function roleModules(role, row = roleRow(role)) {
  if (SUPER.includes(role)) return enabledKeys();
  return onlyEnabled(parseList(row?.modules) ?? (BUILTIN_KEYS.includes(role) ? builtinDefaults(role) : []));
}

/**
 * Built-in roles left as shipped are checked by role name, as the code was written.
 * A new role, or a built-in role whose modules the admin changed, is checked by module instead.
 */
export const roleIsModuleBased = (role, row = roleRow(role)) =>
  !SUPER.includes(role) && (!BUILTIN_KEYS.includes(role) || parseList(row?.modules) !== null);

export function listRoles() {
  const counts = Object.fromEntries(db.prepare('SELECT role, COUNT(*) AS n FROM users WHERE active = 1 GROUP BY role').all().map((r) => [r.role, r.n]));
  return db.prepare('SELECT * FROM roles ORDER BY sort, label').all().map((r) => ({
    key: r.key, label: r.label, description: r.description || '', system: !!r.system, super: SUPER.includes(r.key),
    customised: parseList(r.modules) !== null, modules: roleModules(r.key, r), users: counts[r.key] || 0,
  }));
}

/** Turn a label into a role key: "Senior Therapist" -> "senior_therapist". */
export const roleKeyFrom = (label) => String(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);

export const cleanModuleList = (value) => JSON.stringify([...new Set((value || []).filter((k) => MODULE_KEYS.includes(k)))]);

// ---------------------------------------------------------------- Per-person access
/** Parse a stored access value: null = role defaults, otherwise a list of module keys. */
export const parseAccess = parseList;

/** Clean an access value sent by the admin: null/undefined = role defaults, array = custom. */
export function cleanAccess(value) {
  if (value == null) return null;
  if (!Array.isArray(value)) return undefined;
  return cleanModuleList(value);
}

export const effectiveModules = (user) => {
  if (SUPER.includes(user.role)) return enabledKeys();
  const own = parseList(user.access);
  return own ? onlyEnabled(own) : roleModules(user.role);
};

/** Is this user checked by module (custom access or a module-based role) rather than by role name? */
export const moduleBased = (user) => !SUPER.includes(user.role) && (parseList(user.access) !== null || roleIsModuleBased(user.role));

/** True if one of the user's modules covers this API path (e.g. '/hr/payroll/2026-12'). */
export function apiCovered(modules, apiPath) {
  return enabledModules().some((m) => modules.includes(m.key) && m.api.some((p) => apiPath === p || apiPath.startsWith(p + '/')));
}

/** Block a switched-off area's API, e.g. app.use('/api/leads', featureGate('crm'), ...). */
export const featureGate = (name) => (req, res, next) =>
  featureOn(name) ? next() : res.status(404).json({ error: `${FEATURES[name].label} is switched off in Settings` });
