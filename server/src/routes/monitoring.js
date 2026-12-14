import { Router } from 'express';
import { db, nowLocal, today, getSetting, setSetting, raiseAlert } from '../db.js';
import { allow, isSuper, requireIntegrationKey } from '../auth.js';
import { h, required, HttpError } from '../util.js';
import { buildGo2rtcYaml, DVR_BRANDS, go2rtcStreams, liveAccess, liveConfig, saveLiveConfig, webrtcAnswer } from '../cctvLive.js';

/**
 * CCTV → AI → ERP.
 * A vision AI (vendor box or cloud service) watches the camera feeds and POSTs each detected event to
 * /api/integrations/cctv/events. Every event is logged here; medium/high events also raise an owner alert.
 * For demos, a built-in simulator produces realistic events.
 */
export const EVENT_TYPES = {
  reception_unattended: { label: 'Reception desk unattended', severity: 'high' },
  long_wait: { label: 'Patient waiting too long', severity: 'medium' },
  phone_use: { label: 'Staff using mobile phone during session', severity: 'medium' },
  staff_idle: { label: 'Staff idle in treatment room', severity: 'low' },
  restricted_entry: { label: 'Unauthorised entry to restricted area', severity: 'high' },
  crowding: { label: 'Waiting area crowded', severity: 'medium' },
  after_hours: { label: 'Movement detected after hours', severity: 'high' },
  staff_arrival: { label: 'Staff arrival recognised', severity: 'low' },
  no_uniform: { label: 'Staff without uniform / ID', severity: 'low' },
  door_open: { label: 'Treatment room door left open', severity: 'low' },
};

const canView = (user, cam) => isSuper(user) || cam.view_roles.split(',').includes(user.role) || cam.doctor_id === user.id;

export function recordEvent(e) {
  const def = EVENT_TYPES[e.type] || { label: e.type, severity: 'low' };
  const severity = ['low', 'medium', 'high'].includes(e.severity) ? e.severity : def.severity;
  const cam = e.camera_id ? db.prepare('SELECT * FROM cameras WHERE id = ?').get(e.camera_id) : null;
  const info = db.prepare(`INSERT INTO cctv_events (camera_id, type, severity, description, staff_id, confidence, source, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(cam?.id ?? null, e.type, severity, e.description || def.label, e.staff_id || null,
    e.confidence ?? null, e.source || 'ai', e.occurred_at || nowLocal());
  const id = Number(info.lastInsertRowid);
  if (severity !== 'low') {
    raiseAlert({
      key: `cctv:${id}`, type: 'cctv', severity,
      title: `CCTV: ${def.label}${cam ? ` – ${cam.name}` : ''}`,
      message: e.description || def.label, link: '/cctv',
    });
  }
  return id;
}

const r = Router();
export const cctvWebhook = Router();
cctvWebhook.post('/', requireIntegrationKey, h((req, res) => {
  required(req.body, ['type']);
  res.status(201).json({ id: recordEvent({ ...req.body, source: 'ai' }) });
}));

r.get('/cameras', (req, res) => {
  const cams = db.prepare(`SELECT c.*, u.name AS doctor_name FROM cameras c LEFT JOIN users u ON u.id = c.doctor_id ORDER BY COALESCE(c.channel, 999), c.id`).all();
  res.json(cams.filter((c) => canView(req.user, c)).map((c) => ({
    ...c,
    events_today: db.prepare('SELECT COUNT(*) AS n FROM cctv_events WHERE camera_id = ? AND substr(occurred_at,1,10) = ?').get(c.id, today()).n,
  })));
});

r.put('/cameras/:id', allow('manager'), h((req, res) => {
  const cam = db.prepare('SELECT * FROM cameras WHERE id = ?').get(req.params.id);
  if (!cam) throw new HttpError(404, 'Camera not found');
  const fields = ['name', 'location', 'doctor_id', 'stream_url', 'mic_enabled', 'ai_enabled', 'view_roles', 'status', 'stream_name'];
  for (const f of fields) {
    if (req.body[f] === undefined) continue;
    let v = req.body[f];
    if (['mic_enabled', 'ai_enabled'].includes(f)) v = v ? 1 : 0;
    if (f === 'mic_enabled' && v && !cam.has_mic) throw new HttpError(400, 'This camera has no microphone');
    db.prepare(`UPDATE cameras SET ${f} = ? WHERE id = ?`).run(v === '' ? null : v, cam.id);
  }
  res.json(db.prepare('SELECT * FROM cameras WHERE id = ?').get(cam.id));
}));

// ---------------------------------------------------------------- Live view (go2rtc)

/** Is go2rtc running, which streams it has, and may this viewer watch from where they are? */
r.get('/live/status', h(async (req, res) => {
  const streams = await go2rtcStreams();
  res.json({
    connected: streams !== null,
    streams: streams || [],
    access: liveAccess(req, req.query),
    ...(isSuper(req.user) ? { config: liveConfig(), brands: Object.fromEntries(Object.entries(DVR_BRANDS).map(([k, v]) => [k, v.label])) } : {}),
  });
}));

r.put('/live/config', allow(), h((req, res) => res.json(saveLiveConfig(req.body))));

/** Make go2rtc.yaml from the DVR details. The DVR password goes into the file only; it is not saved in the ERP. */
r.post('/live/go2rtc-config', allow(), h((req, res) => res.json(buildGo2rtcYaml(req.body))));

/**
 * Create one ERP camera per DVR channel (Camera 1 … N, linked to go2rtc streams cam1 … camN).
 * replace: also remove the sample cameras that are not linked to a DVR channel.
 */
r.post('/live/setup-cameras', allow(), h((req, res) => {
  const n = Math.trunc(Number(req.body.channels));
  if (!(n >= 1 && n <= 64)) throw new HttpError(400, 'Number of cameras must be 1 to 64');
  const names = Array.isArray(req.body.names) ? req.body.names : [];
  const find = db.prepare('SELECT id FROM cameras WHERE channel = ?');
  const add = db.prepare(`INSERT INTO cameras (name, location, has_mic, mic_enabled, ai_enabled, view_roles, status, channel, stream_name)
    VALUES (?, ?, 1, 0, 1, 'owner,manager', 'online', ?, ?)`);
  let created = 0;
  for (let ch = 1; ch <= n; ch++) {
    const name = String(names[ch - 1] || '').trim() || `Camera ${ch}`;
    const cur = find.get(ch);
    if (cur) db.prepare('UPDATE cameras SET stream_name = ? WHERE id = ?').run(`cam${ch}`, cur.id);
    else { add.run(name, name, ch, `cam${ch}`); created++; }
  }
  const removed = req.body.replace ? db.prepare('DELETE FROM cameras WHERE channel IS NULL').run().changes : 0;
  res.json({ created, removed, cameras: db.prepare('SELECT * FROM cameras ORDER BY COALESCE(channel, 999), id').all() });
}));

/** WebRTC: the browser sends its offer, the ERP checks permission + location, go2rtc answers. */
r.post('/live/:id/webrtc', h(async (req, res) => {
  const cam = db.prepare('SELECT * FROM cameras WHERE id = ?').get(req.params.id);
  if (!cam) throw new HttpError(404, 'Camera not found');
  if (!canView(req.user, cam)) throw new HttpError(403, 'You do not have access to this camera');
  if (!cam.stream_name) throw new HttpError(400, 'This camera is not linked to the DVR yet');
  const access = liveAccess(req, req.body);
  if (!access.allowed) throw new HttpError(403, access.reason);
  // Sound only where the microphone is switched on for this room.
  if (!cam.mic_enabled && /^m=audio/m.test(String(req.body.sdp || ''))) throw new HttpError(403, 'Sound is switched off for this camera');
  res.json({ sdp: await webrtcAnswer(cam.stream_name, req.body.sdp) });
}));

r.get('/events', allow('manager'), (req, res) => {
  const where = [];
  const params = [];
  if (req.query.date) { where.push('substr(e.occurred_at,1,10) = ?'); params.push(req.query.date); }
  if (req.query.severity) { where.push('e.severity = ?'); params.push(req.query.severity); }
  if (req.query.camera_id) { where.push('e.camera_id = ?'); params.push(req.query.camera_id); }
  if (req.query.open) where.push('e.acknowledged_at IS NULL');
  const rows = db.prepare(`SELECT e.*, c.name AS camera_name, c.location, s.name AS staff_name, a.name AS acknowledged_by_name
    FROM cctv_events e LEFT JOIN cameras c ON c.id = e.camera_id LEFT JOIN users s ON s.id = e.staff_id LEFT JOIN users a ON a.id = e.acknowledged_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.occurred_at DESC, e.id DESC LIMIT 300`).all(...params);
  res.json(rows.map((e) => ({ ...e, label: EVENT_TYPES[e.type]?.label || e.type })));
});

r.get('/summary', allow('manager'), (req, res) => {
  const t = today();
  const bySeverity = Object.fromEntries(db.prepare(`SELECT severity, COUNT(*) AS n FROM cctv_events WHERE substr(occurred_at,1,10) = ? GROUP BY severity`).all(t).map((x) => [x.severity, x.n]));
  const byType = db.prepare(`SELECT type, COUNT(*) AS n FROM cctv_events WHERE occurred_at >= ? GROUP BY type ORDER BY n DESC`).all(`${t.slice(0, 8)}01`)
    .map((x) => ({ ...x, label: EVENT_TYPES[x.type]?.label || x.type }));
  res.json({
    today: { low: 0, medium: 0, high: 0, ...bySeverity },
    open: db.prepare('SELECT COUNT(*) AS n FROM cctv_events WHERE acknowledged_at IS NULL AND severity != ?').get('low').n,
    byType, simulator: getSetting('cctv_simulator', true), types: EVENT_TYPES,
  });
});

r.post('/events/:id/ack', allow('manager'), h((req, res) => {
  db.prepare('UPDATE cctv_events SET acknowledged_by = ?, acknowledged_at = ? WHERE id = ?').run(req.user.id, nowLocal(), req.params.id);
  db.prepare('UPDATE alerts SET resolved_at = ? WHERE key = ? AND resolved_at IS NULL').run(nowLocal(), `cctv:${req.params.id}`);
  res.json({ ok: true });
}));

/** Manual event (e.g. owner flags something seen on the live feed). */
r.post('/events', allow('manager'), h((req, res) => {
  required(req.body, ['type']);
  res.status(201).json({ id: recordEvent({ ...req.body, source: 'manual' }) });
}));

r.put('/simulator', allow('manager'), h((req, res) => {
  setSetting('cctv_simulator', !!req.body.enabled);
  res.json({ enabled: !!req.body.enabled });
}));

r.post('/simulate', allow('manager'), h((req, res) => res.status(201).json({ id: simulateEvent(true) })));

/** Demo AI: produce one plausible event for a random AI-enabled camera. */
export function simulateEvent(force = false) {
  if (!force && !getSetting('cctv_simulator', true)) return null;
  const hour = new Date().getHours();
  const cams = db.prepare('SELECT * FROM cameras WHERE ai_enabled = 1 AND status = ?').all('online');
  if (!cams.length) return null;
  const cam = cams[Math.floor(Math.random() * cams.length)];
  const staff = db.prepare(`SELECT id, name FROM users WHERE active = 1 AND role NOT IN ('owner') ORDER BY RANDOM() LIMIT 1`).get();
  const byLocation = {
    reception: ['reception_unattended', 'long_wait', 'crowding', 'staff_arrival', 'no_uniform'],
    waiting: ['long_wait', 'crowding'],
    doctor: ['phone_use', 'door_open', 'staff_idle'],
    treatment: ['phone_use', 'staff_idle', 'door_open'],
    pharmacy: ['restricted_entry', 'staff_idle'],
    entrance: ['staff_arrival', 'after_hours'],
  };
  let types = byLocation[cam.location] || Object.keys(EVENT_TYPES);
  if (hour >= 9 && hour < 20) types = types.filter((t) => t !== 'after_hours');
  const type = types[Math.floor(Math.random() * types.length)];
  const minutes = 5 + Math.floor(Math.random() * 25);
  const describe = {
    reception_unattended: `No staff at reception desk for ${minutes} min while ${1 + Math.floor(Math.random() * 4)} visitors present`,
    long_wait: `Patient waiting ${15 + minutes} min without being attended`,
    crowding: `${6 + Math.floor(Math.random() * 6)} people in waiting area`,
    phone_use: `${staff?.name || 'Staff member'} using phone for ${Math.ceil(minutes / 3)} min during an active session`,
    staff_idle: `${staff?.name || 'Staff member'} idle for ${minutes} min`,
    restricted_entry: `Unrecognised person entered ${cam.name}`,
    after_hours: `Motion detected at ${cam.name} outside clinic hours`,
    staff_arrival: `${staff?.name || 'Staff member'} recognised entering the clinic`,
    no_uniform: `${staff?.name || 'Staff member'} on floor without uniform/ID card`,
    door_open: `Door left open for ${minutes} min during a session`,
  };
  return recordEvent({
    camera_id: cam.id, type, description: describe[type],
    staff_id: ['phone_use', 'staff_idle', 'staff_arrival', 'no_uniform'].includes(type) ? staff?.id : null,
    confidence: Math.round((0.78 + Math.random() * 0.2) * 100) / 100, source: 'ai',
  });
}

export default r;
