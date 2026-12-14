/**
 * Every ERP module, as in the website sidebar. [path, label, icon, access]
 * access: null = everyone, 'super' = owner / admin only, otherwise a module key the admin can grant per user
 * (same keys as server/src/modules.js).
 */
export const MODULE_GROUPS = [
  { group: 'Overview', items: [
    ['/', 'Dashboard', 'dashboard', null],
    ['/assistant', 'Ask Claude', 'auto-awesome', 'assistant'],
    ['/alerts', 'Owner alerts', 'notifications', 'alerts'],
    ['/cctv', 'CCTV & AI monitor', 'videocam', 'cctv'],
  ] },
  { group: 'Front desk', items: [
    ['/walk-ins', 'Walk-ins', 'directions-walk', 'walkins'],
    ['/leads', 'Leads (CRM)', 'filter-alt', 'leads'],
    ['/calls', 'Calls & IVR', 'phone', 'calls'],
    ['/appointments', 'Appointments', 'event', 'appointments'],
    ['/patients', 'Patients', 'people', 'patients'],
  ] },
  { group: 'Clinic operations', items: [
    ['/doctors', 'Doctors', 'medical-services', 'doctors'],
    ['/doctors/schedule', 'Doctor schedule', 'event-available', 'doctors'],
    ['/doctors/performance', 'Doctor performance', 'insights', 'doctor_performance'],
    ['/machines', 'Machine usage', 'precision-manufacturing', 'machines'],
    ['/inventory', 'Inventory & barcodes', 'inventory', 'inventory'],
    ['/services', 'Services', 'spa', 'services'],
    ['/sops', 'SOPs & checklists', 'checklist', 'sops'],
  ] },
  { group: 'Admin & finance', items: [
    ['/billing', 'Billing', 'receipt-long', 'billing'],
    ['/expenses', 'Expenses', 'account-balance-wallet', 'expenses'],
    ['/reports/projections', 'Revenue projections', 'trending-up', 'projections'],
    ['/tasks', 'Tasks & time (team)', 'assignment', 'tasks'],
    ['/hr/attendance', 'Attendance & leave (team)', 'schedule', 'team_attendance'],
    ['/hr/payroll', 'Payroll', 'payments', 'payroll'],
    ['/hr/hiring', 'Hiring checklist', 'badge', 'hiring'],
    ['/hr/probation', 'Probation', 'person', 'probation'],
  ] },
  { group: 'Company', items: [
    ['/org-chart', 'Org chart', 'account-tree', 'org'],
    ['/module-map', 'ERP module map', 'map', 'org'],
    ['/users', 'Staff & logins', 'manage-accounts', 'super'],
    ['/roles', 'Roles & access', 'admin-panel-settings', 'super'],
    ['/settings', 'Settings', 'settings', 'super'],
  ] },
];

const isSuper = (user) => user.role === 'owner' || user.role === 'admin';

/** Modules this user may open, grouped. */
export function modulesFor(user) {
  // user.modules comes from the server and already leaves out switched-off areas (e.g. CRM), also for owner / admin.
  const can = (access) => access === null || (access === 'super' ? isSuper(user) : (user.modules || []).includes(access));
  return MODULE_GROUPS
    .map((g) => ({ group: g.group, items: g.items.filter(([, , , access]) => can(access)).map(([path, label, icon]) => ({ path, label, icon })) }))
    .filter((g) => g.items.length);
}
