const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
export const addMonths = (m, n) => { const d = new Date(`${m}-01T00:00:00`); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };

/** '2026-12-09' → 'Wed, 09 Dec' */
export const fmtDay = (s) => { if (!s) return ''; const d = new Date(`${s.slice(0, 10)}T00:00:00`); return `${DAYS[d.getDay()]}, ${pad(d.getDate())} ${MONTHS[d.getMonth()]}`; };
export const fmtMonth = (m) => { const d = new Date(`${m}-01T00:00:00`); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

/** '13:05' → '1:05 PM' */
export function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.slice(0, 5).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

export const fmtMins = (m) => { if (!m) return '0m'; const h = Math.floor(m / 60); return h ? `${h}h ${pad(m % 60)}m` : `${m}m`; };
export const fmtDist = (m) => (m == null ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

/** Seconds since a server local timestamp 'YYYY-MM-DD HH:MM:SS'. */
export const secondsSince = (ts) => Math.max(0, Math.floor((Date.now() - new Date(ts.replace(' ', 'T')).getTime()) / 1000));
export const fmtClock = (secs) => `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;

/** Distance in metres between two points (haversine), same as the server. */
export function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export const GEO = {
  inside: { label: 'At clinic', fg: '#1f6b33', bg: '#e8f3ea' },
  outside: { label: 'Outside', fg: '#a3261b', bg: '#fbe9e7' },
  field: { label: 'Field staff', fg: '#44505f', bg: '#eceff3' },
  unknown: { label: 'No GPS', fg: '#6e685d', bg: '#f1eee8' },
};
