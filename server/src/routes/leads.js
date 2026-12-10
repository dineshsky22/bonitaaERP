import { Router } from 'express';
import { db, tx, today, shiftDays, nowLocal } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';

const r = Router();
const crm = allow('manager', 'receptionist', 'sales');
r.use(crm);

export const STATUSES = ['new', 'contacted', 'visited', 'converted', 'lost'];
export const SOURCES = {
  walk_in: 'offline', referral: 'offline', camp: 'offline', hoarding: 'offline',
  instagram: 'digital', facebook: 'digital', google: 'digital', website: 'digital', ivr_call: 'digital',
};
/** Follow-up cadence after each attempt: day 1, day 3, day 7, then weekly. */
const CADENCE = [1, 3, 7, 7];

const SELECT = `
  SELECT l.*, u.name AS assigned_name, p.code AS patient_code,
    (SELECT COUNT(*) FROM lead_activities a WHERE a.lead_id = l.id) AS activity_count
  FROM leads l LEFT JOIN users u ON u.id = l.assigned_to LEFT JOIN patients p ON p.id = l.patient_id`;

function getLead(id) {
  const lead = db.prepare(`${SELECT} WHERE l.id = ?`).get(id);
  if (!lead) throw new HttpError(404, 'Lead not found');
  lead.activities = db.prepare(`SELECT a.*, u.name AS user_name FROM lead_activities a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.lead_id = ? ORDER BY a.id DESC`).all(id);
  lead.calls = db.prepare('SELECT * FROM calls WHERE lead_id = ? ORDER BY id DESC').all(id);
  return lead;
}

function activity(leadId, type, body, userId) {
  db.prepare('INSERT INTO lead_activities (lead_id, type, body, user_id) VALUES (?, ?, ?, ?)').run(leadId, type, body, userId);
}

export function createLead(data, userId) {
  const source = data.source || 'website';
  const status = data.status || (source === 'walk_in' ? 'visited' : 'new');
  const existingPatient = db.prepare('SELECT id FROM patients WHERE phone = ?').get(data.phone);
  const info = db.prepare(`INSERT INTO leads (name, phone, email, channel, source, interest, status, assigned_to, patient_id, next_follow_up, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    data.name, data.phone, data.email || null, SOURCES[source] || 'digital', source, data.interest || null, status,
    data.assigned_to || null, existingPatient?.id ?? null,
    data.next_follow_up || shiftDays(today(), CADENCE[0]), data.notes || null, userId ?? null);
  const id = Number(info.lastInsertRowid);
  activity(id, 'status', `Lead created from ${source.replace('_', ' ')} (${status})`, userId);
  return id;
}

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('l.status = ?'); params.push(req.query.status); }
  if (req.query.source) { where.push('l.source = ?'); params.push(req.query.source); }
  if (req.query.assigned_to) { where.push('l.assigned_to = ?'); params.push(req.query.assigned_to); }
  if (req.query.q) {
    where.push('(l.name LIKE ? OR l.phone LIKE ? OR l.interest LIKE ?)');
    const q = `%${req.query.q}%`; params.push(q, q, q);
  }
  res.json(db.prepare(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.updated_at DESC LIMIT 500`).all(...params));
});

// Follow-up queue: open leads due today or overdue. Walk-ins first (they convert best), then oldest due date.
r.get('/follow-ups', (req, res) => {
  res.json(db.prepare(`${SELECT}
    WHERE l.status IN ('new','contacted','visited') AND l.next_follow_up IS NOT NULL AND l.next_follow_up <= ?
    ORDER BY CASE WHEN l.source = 'walk_in' THEN 0 ELSE 1 END, l.next_follow_up, l.id`).all(today()));
});

// Conversion by source: shows which channels convert (walk-ins usually best).
r.get('/stats', (req, res) => {
  const bySource = db.prepare(`
    SELECT source, channel, COUNT(*) AS total,
      SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) AS converted,
      SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lost
    FROM leads GROUP BY source ORDER BY total DESC`).all()
    .map((s) => ({ ...s, rate: s.total ? Math.round((s.converted / s.total) * 1000) / 10 : 0 }));
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const row of db.prepare('SELECT status, COUNT(*) AS n FROM leads GROUP BY status').all()) byStatus[row.status] = row.n;
  const t = today();
  const walkInsToday = db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE source = 'walk_in' AND substr(created_at,1,10) = ?`).get(t).n;
  const dueToday = db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE status IN ('new','contacted','visited') AND next_follow_up <= ?`).get(t).n;
  res.json({ bySource, byStatus, walkInsToday, dueToday });
});

r.get('/:id', h((req, res) => res.json(getLead(req.params.id))));

r.post('/', h((req, res) => {
  required(req.body, ['name', 'phone', 'source']);
  if (!SOURCES[req.body.source]) throw new HttpError(400, 'Unknown lead source');
  const id = tx(() => createLead({ ...req.body, assigned_to: req.body.assigned_to || req.user.id }, req.user.id));
  res.status(201).json(getLead(id));
}));

/**
 * Walk-in capture: one step at the front desk. Creates the lead (status visited),
 * optionally registers the patient and books a consultation, and schedules the day-1 follow-up.
 */
r.post('/walk-in', h((req, res) => {
  required(req.body, ['name', 'phone']);
  const result = tx(() => {
    const leadId = createLead({ ...req.body, source: 'walk_in', status: 'visited', assigned_to: req.body.assigned_to || req.user.id }, req.user.id);
    let patientId = db.prepare('SELECT patient_id FROM leads WHERE id = ?').get(leadId).patient_id;
    if (req.body.register_patient && !patientId) {
      const info = db.prepare('INSERT INTO patients (name, phone, email, gender, source, notes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(req.body.name, req.body.phone, req.body.email || null, req.body.gender || null, 'walk_in', req.body.notes || null);
      patientId = Number(info.lastInsertRowid);
      db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BP${String(patientId).padStart(5, '0')}`, patientId);
      db.prepare('UPDATE leads SET patient_id = ? WHERE id = ?').run(patientId, leadId);
      activity(leadId, 'note', 'Registered as patient', req.user.id);
    }
    let appointmentId = null;
    if (req.body.book && patientId && req.body.doctor_id) {
      const info = db.prepare(`INSERT INTO appointments (patient_id, doctor_id, service_id, date, time, status, reason, created_by)
        VALUES (?, ?, ?, ?, ?, 'checked_in', ?, ?)`).run(patientId, req.body.doctor_id, req.body.service_id || null,
        today(), req.body.time || nowLocal().slice(11, 16), req.body.interest || 'Walk-in consultation', req.user.id);
      appointmentId = Number(info.lastInsertRowid);
      activity(leadId, 'visit', 'Consultation booked and checked in', req.user.id);
    }
    return { leadId, patientId, appointmentId };
  });
  res.status(201).json({ ...result, lead: getLead(result.leadId) });
}));

r.put('/:id', h((req, res) => {
  const lead = getLead(req.params.id);
  const data = pick(req.body, ['name', 'phone', 'email', 'interest', 'assigned_to', 'next_follow_up', 'notes', 'source']);
  if (data.source) {
    if (!SOURCES[data.source]) throw new HttpError(400, 'Unknown lead source');
    data.channel = SOURCES[data.source];
  }
  if (req.body.status && req.body.status !== lead.status) {
    if (!STATUSES.includes(req.body.status)) throw new HttpError(400, 'Invalid status');
    if (req.body.status === 'lost' && !req.body.lost_reason) throw new HttpError(400, 'Give a reason for marking the lead lost');
    data.status = req.body.status;
    if (req.body.status === 'lost') { data.lost_reason = req.body.lost_reason; data.next_follow_up = null; }
    if (req.body.status === 'converted') data.next_follow_up = null;
    activity(lead.id, 'status', `Status: ${lead.status} → ${req.body.status}${req.body.lost_reason ? ` (${req.body.lost_reason})` : ''}`, req.user.id);
  }
  if (Object.keys(data).length) {
    data.updated_at = nowLocal();
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE leads SET ${sql} WHERE id = ?`).run(...values, lead.id);
  }
  res.json(getLead(lead.id));
}));

/** Log a follow-up attempt (call / WhatsApp / note). Moves new → contacted and schedules the next follow-up. */
r.post('/:id/activities', h((req, res) => {
  required(req.body, ['type']);
  const lead = getLead(req.params.id);
  tx(() => {
    activity(lead.id, req.body.type, req.body.body || null, req.user.id);
    if (['call', 'whatsapp'].includes(req.body.type)) {
      const count = lead.follow_up_count + 1;
      const next = req.body.next_follow_up || shiftDays(today(), CADENCE[Math.min(count, CADENCE.length - 1)]);
      const status = lead.status === 'new' ? 'contacted' : lead.status;
      const open = ['new', 'contacted', 'visited'].includes(status);
      db.prepare('UPDATE leads SET follow_up_count = ?, next_follow_up = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(count, open ? next : null, status, nowLocal(), lead.id);
      if (status !== lead.status) activity(lead.id, 'status', `Status: ${lead.status} → ${status}`, req.user.id);
    }
  });
  res.json(getLead(lead.id));
}));

/** Convert: link or create the patient record and mark converted. */
r.post('/:id/convert', h((req, res) => {
  const lead = getLead(req.params.id);
  if (lead.status === 'converted') throw new HttpError(400, 'Lead is already converted');
  tx(() => {
    let patientId = lead.patient_id || db.prepare('SELECT id FROM patients WHERE phone = ?').get(lead.phone)?.id;
    if (!patientId) {
      const info = db.prepare('INSERT INTO patients (name, phone, email, source) VALUES (?, ?, ?, ?)').run(lead.name, lead.phone, lead.email, lead.source);
      patientId = Number(info.lastInsertRowid);
      db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BP${String(patientId).padStart(5, '0')}`, patientId);
    }
    db.prepare(`UPDATE leads SET status = 'converted', patient_id = ?, next_follow_up = NULL, updated_at = ? WHERE id = ?`)
      .run(patientId, nowLocal(), lead.id);
    activity(lead.id, 'status', `Converted to patient`, req.user.id);
  });
  res.json(getLead(lead.id));
}));

r.delete('/:id', allow(), h((req, res) => {
  db.prepare('UPDATE calls SET lead_id = NULL WHERE lead_id = ?').run(req.params.id);
  db.prepare('DELETE FROM leads WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

export default r;
