/**
 * GPS check-in geofence: staff check in / out from their phone, and the ERP records how far they were from the clinic.
 * Inside the radius (100 m by default) is "inside"; field staff on the exempt list are "field"; anyone else is "outside".
 */
import { db, getSetting, setSetting, raiseAlert } from './db.js';
import { HttpError } from './util.js';

// Placeholder clinic location (Coimbatore). Set the real one in Settings → GPS check-in.
export const DEFAULT_FENCE = { lat: 11.0168, lng: 76.9558, radius_m: 100, mode: 'flag', exempt: [] };

export const fence = () => ({ ...DEFAULT_FENCE, ...(getSetting('geofence') || {}) });

export function saveFence(body) {
  const f = { ...fence() };
  const lat = Number(body.lat), lng = Number(body.lng), radius = Number(body.radius_m);
  if (body.lat !== undefined) { if (!(lat >= -90 && lat <= 90)) throw new HttpError(400, 'Latitude must be between -90 and 90'); f.lat = lat; }
  if (body.lng !== undefined) { if (!(lng >= -180 && lng <= 180)) throw new HttpError(400, 'Longitude must be between -180 and 180'); f.lng = lng; }
  if (body.radius_m !== undefined) { if (!(radius >= 20 && radius <= 5000)) throw new HttpError(400, 'Radius must be 20 to 5000 metres'); f.radius_m = Math.round(radius); }
  if (body.mode !== undefined) { if (!['flag', 'block'].includes(body.mode)) throw new HttpError(400, 'Mode must be flag or block'); f.mode = body.mode; }
  if (body.exempt !== undefined) f.exempt = (Array.isArray(body.exempt) ? body.exempt : []).map(Number).filter(Boolean);
  setSetting('geofence', f);
  return f;
}

/** Distance in metres between two lat/lng points (haversine). */
export function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/**
 * Check a check-in / check-out position against the geofence.
 * Returns { lat, lng, distance_m, geo_status } or throws when the fence is in block mode.
 */
export function geoCheck(userId, coords, action = 'check in') {
  const f = fence();
  const ok = coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng));
  const exempt = f.exempt.includes(Number(userId));
  if (!ok) {
    if (f.mode === 'block' && !exempt) throw new HttpError(400, `Turn on location (GPS) to ${action}. The clinic only allows ${action} within ${f.radius_m} m.`);
    return { lat: null, lng: null, distance_m: null, geo_status: 'unknown' };
  }
  const p = { lat: Number(coords.lat), lng: Number(coords.lng) };
  const d = distanceM(f, p);
  const geo_status = d <= f.radius_m ? 'inside' : exempt ? 'field' : 'outside';
  if (geo_status === 'outside' && f.mode === 'block') {
    throw new HttpError(400, `You are ${fmtDist(d)} from the clinic. You can ${action} only within ${f.radius_m} m.`);
  }
  return { ...p, distance_m: d, geo_status };
}

export const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

export function alertOutside(userId, distance, action, attendanceId) {
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  raiseAlert({
    key: `geo-${action}-${attendanceId}`, type: 'hr', severity: 'medium',
    title: `${u?.name || 'Staff'} ${action === 'in' ? 'checked in' : 'checked out'} outside the clinic`,
    message: `${fmtDist(distance)} from the clinic (allowed: ${fence().radius_m} m)`, link: '/hr/attendance',
  });
}

/** Point `meters` away from origin on a compass bearing. */
function offset(o, meters, bearingDeg) {
  const b = (bearingDeg * Math.PI) / 180;
  return { lat: o.lat + (meters * Math.cos(b)) / 111320, lng: o.lng + (meters * Math.sin(b)) / (111320 * Math.cos((o.lat * Math.PI) / 180)) };
}

/**
 * Demo data: give seeded check-ins realistic positions (most inside the fence, a few outside, field staff out in the city).
 * Only touches rows that never had a GPS check (geo_status IS NULL), so real check-ins are left alone.
 */
export function fillDemoGeo() {
  const rows = db.prepare(`SELECT a.id, a.user_id, a.check_out, u.email FROM attendance a JOIN users u ON u.id = a.user_id
    WHERE a.geo_status IS NULL AND a.check_in IS NOT NULL AND a.source != 'manual'`).all();
  if (!rows.length) return;
  let f = fence();
  if (!getSetting('geofence')) {
    const field = db.prepare(`SELECT id FROM users WHERE email = 'field@bonitaa.com'`).get();
    f = saveFence({ exempt: field ? [field.id] : [] });
  }
  const upd = db.prepare(`UPDATE attendance SET lat = ?, lng = ?, distance_m = ?, geo_status = ?,
    out_lat = ?, out_lng = ?, out_distance_m = ?, out_geo_status = ? WHERE id = ?`);
  const rnd = (seed) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); };
  for (const r of rows) {
    const field = f.exempt.includes(r.user_id);
    const pos = (salt) => {
      const a = rnd(r.id * 7 + salt), b = rnd(r.id * 13 + salt);
      const meters = field ? 900 + a * 5200 : a < 0.06 ? 160 + b * 900 : 6 + b * 80;
      const p = offset(f, meters, rnd(r.id * 3 + salt) * 360);
      const d = distanceM(f, p);
      return [p.lat, p.lng, d, d <= f.radius_m ? 'inside' : field ? 'field' : 'outside'];
    };
    const inn = pos(1);
    const out = r.check_out ? pos(2) : [null, null, null, null];
    upd.run(...inn, ...out, r.id);
  }
}
