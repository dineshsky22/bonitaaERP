import { Router } from 'express';
import { db, tx, nowLocal, getSetting, setSetting, raiseAlert } from '../db.js';
import { allow, requireIntegrationKey } from '../auth.js';
import { h, required, HttpError } from '../util.js';
import { createLead } from './leads.js';

/** Default IVR flow. Editable in Settings. */
export const DEFAULT_IVR = {
  greeting: 'Hello, and welcome to Bonitaa Skin and Hair Clinic.',
  menu: [
    { key: '1', label: 'Book a new consultation', route: 'sales' },
    { key: '2', label: 'Existing patient – appointment or follow-up', route: 'reception' },
    { key: '3', label: 'Hair treatment enquiry', route: 'sales' },
    { key: '4', label: 'Skin treatment enquiry', route: 'sales' },
    { key: '0', label: 'Talk to the front desk', route: 'reception' },
  ],
  after_hours: 'Our clinic is open 9:45 AM to 8 PM. Please leave your name after the beep and we will call you back.',
};

/**
 * Log one call. Matches the caller's number to a patient or an open lead; an unknown number becomes
 * a new lead (source ivr_call) so no enquiry is lost. Missed calls raise a call-back alert.
 */
export function logCall(c, userId = null) {
  return tx(() => {
    const phone = String(c.from_number).replace(/\D/g, '').slice(-10);
    const patient = db.prepare(`SELECT id, name FROM patients WHERE replace(replace(phone,' ',''),'+91','') LIKE ?`).get(`%${phone}`);
    let lead = db.prepare(`SELECT id FROM leads WHERE replace(replace(phone,' ',''),'+91','') LIKE ? AND status NOT IN ('converted','lost') ORDER BY id DESC`).get(`%${phone}`);
    const ivr = getSetting('ivr', DEFAULT_IVR);
    const option = ivr.menu.find((m) => m.key === String(c.ivr_option));
    if (!patient && !lead) {
      const leadId = createLead({
        name: c.caller_name || `Caller ${phone}`, phone, source: 'ivr_call',
        interest: option?.label || null, notes: 'Auto-created from IVR call',
      }, userId);
      lead = { id: leadId };
    }
    const info = db.prepare(`INSERT INTO calls (direction, from_number, to_number, ivr_option, status, duration_sec, agent_id, lead_id, patient_id, recording_url, provider_call_id, notes, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      c.direction || 'inbound', phone, c.to_number || null, option ? `${option.key} · ${option.label}` : c.ivr_option || null,
      c.status, Number(c.duration_sec) || 0, c.agent_id || null, lead?.id ?? null, patient?.id ?? null,
      c.recording_url || null, c.provider_call_id || null, c.notes || null, c.started_at || nowLocal());
    const callId = Number(info.lastInsertRowid);
    if (lead?.id) {
      db.prepare('INSERT INTO lead_activities (lead_id, type, body, user_id) VALUES (?, ?, ?, ?)')
        .run(lead.id, 'call', `${c.status === 'answered' ? 'Inbound call answered' : 'Missed inbound call'}${option ? ` – IVR ${option.key}: ${option.label}` : ''}`, userId);
    }
    if (c.status !== 'answered') {
      raiseAlert({
        key: `missed_call:${phone}`, type: 'missed_call', severity: 'medium',
        title: `Missed call from ${patient?.name || phone}`,
        message: `${option ? `Chose "${option.label}". ` : ''}Call back within 15 minutes.`, link: '/calls',
      });
    }
    return callId;
  });
}

const r = Router();

// Webhook for the telephony/IVR provider (Exotel, Knowlarity, MyOperator…): POST JSON with x-api-key.
export const ivrWebhook = Router();
ivrWebhook.post('/', requireIntegrationKey, h((req, res) => {
  required(req.body, ['from_number', 'status']);
  res.status(201).json({ id: logCall(req.body) });
}));

r.use(allow('manager', 'receptionist', 'sales'));

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('c.status = ?'); params.push(req.query.status); }
  if (req.query.date) { where.push('substr(c.started_at,1,10) = ?'); params.push(req.query.date); }
  if (req.query.pending) where.push(`c.status != 'answered' AND c.callback_done = 0`);
  res.json(db.prepare(`
    SELECT c.*, l.name AS lead_name, l.status AS lead_status, p.name AS patient_name, p.code AS patient_code, u.name AS agent_name
    FROM calls c LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN patients p ON p.id = c.patient_id LEFT JOIN users u ON u.id = c.agent_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.started_at DESC LIMIT 300`).all(...params));
});

r.get('/ivr', (req, res) => res.json(getSetting('ivr', DEFAULT_IVR)));

r.put('/ivr', allow('manager'), h((req, res) => {
  required(req.body, ['greeting', 'menu']);
  if (!Array.isArray(req.body.menu) || !req.body.menu.length) throw new HttpError(400, 'IVR menu needs at least one option');
  setSetting('ivr', { greeting: req.body.greeting, menu: req.body.menu, after_hours: req.body.after_hours || '' });
  res.json(getSetting('ivr'));
}));

// Demo: simulate an inbound call coming through the IVR.
r.post('/simulate', h((req, res) => {
  const known = Math.random() < 0.4
    ? db.prepare('SELECT phone, name FROM patients ORDER BY RANDOM() LIMIT 1').get()
    : null;
  const names = ['Saranya', 'Mohan Raj', 'Keerthana', 'Arjun', 'Nandhini', 'Bala Murugan', 'Revathi', 'Sathish'];
  const phone = known?.phone || `9${Math.floor(100000000 + Math.random() * 899999999)}`;
  const answered = Math.random() < 0.65;
  const id = logCall({
    from_number: phone,
    caller_name: known?.name || names[Math.floor(Math.random() * names.length)],
    ivr_option: ['1', '2', '3', '4', '0'][Math.floor(Math.random() * 5)],
    status: answered ? 'answered' : 'missed',
    duration_sec: answered ? 40 + Math.floor(Math.random() * 300) : 0,
    agent_id: answered ? req.user.id : null,
  }, req.user.id);
  res.status(201).json(db.prepare('SELECT * FROM calls WHERE id = ?').get(id));
}));

r.put('/:id', h((req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id = ?').get(req.params.id);
  if (!call) throw new HttpError(404, 'Call not found');
  tx(() => {
    if (req.body.callback_done !== undefined) {
      db.prepare('UPDATE calls SET callback_done = ? WHERE id = ?').run(req.body.callback_done ? 1 : 0, call.id);
      if (req.body.callback_done) {
        db.prepare(`UPDATE alerts SET resolved_at = ? WHERE key = ? AND resolved_at IS NULL`).run(nowLocal(), `missed_call:${call.from_number}`);
        if (call.lead_id) {
          db.prepare('INSERT INTO lead_activities (lead_id, type, body, user_id) VALUES (?, ?, ?, ?)')
            .run(call.lead_id, 'call', `Called back${req.body.notes ? `: ${req.body.notes}` : ''}`, req.user.id);
        }
      }
    }
    if (req.body.notes !== undefined) db.prepare('UPDATE calls SET notes = ? WHERE id = ?').run(req.body.notes, call.id);
  });
  res.json(db.prepare('SELECT * FROM calls WHERE id = ?').get(call.id));
}));

export default r;
