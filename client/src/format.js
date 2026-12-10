const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export const money = (n) => inr.format(Number(n) || 0);
export const money0 = (n) => inr0.format(Math.round(Number(n) || 0));

export function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d.length === 10 ? d + 'T00:00:00' : d.replace(' ', 'T'));
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function fmtDay(d) {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
}

export function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`;
}
/** "2026-12-08 14:05:00" → "8 Dec, 2:05 PM" */
export function fmtDateTime(s) {
  if (!s) return '—';
  const dt = new Date(s.replace(' ', 'T'));
  return `${dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${fmtTime(s.slice(11, 16))}`;
}
export function ago(s) {
  if (!s) return '';
  const mins = Math.round((Date.now() - new Date(s.replace(' ', 'T'))) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} h ago`;
  return fmtDate(s.slice(0, 10));
}
export const fmtMins = (m) => {
  const n = Math.round(Number(m) || 0);
  return n >= 60 ? `${Math.floor(n / 60)}h ${n % 60}m` : `${n}m`;
};

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function shiftDate(d, days) {
  const dt = new Date(d + 'T00:00:00');
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function age(dob) {
  if (!dob) return '';
  const b = new Date(dob);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}

export const STATUS_LABEL = {
  scheduled: 'Scheduled', checked_in: 'Checked in', completed: 'Completed', cancelled: 'Cancelled', no_show: 'No show',
  paid: 'Paid', partial: 'Partially paid', unpaid: 'Unpaid',
  new: 'New', contacted: 'Contacted', visited: 'Visited', converted: 'Converted', lost: 'Lost',
  answered: 'Answered', missed: 'Missed', voicemail: 'Voicemail',
  todo: 'To do', in_progress: 'In progress', done: 'Done',
  pending: 'Pending', approved: 'Approved', rejected: 'Rejected', received: 'Received', verified: 'Verified',
  present: 'Present', late: 'Late', absent: 'Absent', on_leave: 'On leave', gps_leave: 'Leave (GPS)',
  onboarding: 'Onboarding', probation: 'Probation', confirmed: 'Confirmed', not_confirmed: 'Not hired', exited: 'Exited',
  high: 'High', medium: 'Medium', low: 'Low', online: 'Online', offline: 'Offline',
};

export const ROLE_LABEL = {
  owner: 'Owner', manager: 'Manager', admin: 'Admin & Finance', doctor: 'Doctor',
  receptionist: 'Front desk', pharmacist: 'Pharmacist', sales: 'Sales', staff: 'Staff',
};

export const SOURCE_LABEL = {
  walk_in: 'Walk-in', referral: 'Referral', camp: 'Camp / event', hoarding: 'Hoarding / pamphlet',
  instagram: 'Instagram', facebook: 'Facebook', google: 'Google', website: 'Website', ivr_call: 'IVR call',
};
export const OFFLINE_SOURCES = ['walk_in', 'referral', 'camp', 'hoarding'];
export const DEPT_LABEL = { management: 'Management', sales: 'Sales', clinical: 'Doctors & clinical', admin: 'Admin & Finance' };
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Live elapsed time since a local "YYYY-MM-DD HH:MM:SS" timestamp, as h:mm:ss / m:ss. */
export function elapsed(start) {
  if (!start) return '';
  const s = Math.max(0, Math.floor((Date.now() - new Date(start.replace(' ', 'T')).getTime()) / 1000));
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(hh ? 2 : 1, '0');
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}
export const fmtSecs = (s) => (s ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : '—');
/** Short date for compact cards: "07 Dec" (adds the year only if it differs from this year). */
export function fmtShort(d) {
  if (!d) return '—';
  const dt = new Date(d + 'T00:00:00');
  const opts = { day: '2-digit', month: 'short' };
  if (dt.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return dt.toLocaleDateString('en-IN', opts);
}
