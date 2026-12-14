import { Router } from 'express';
import { db } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';

const r = Router();
const STATUSES = ['scheduled', 'checked_in', 'completed', 'cancelled', 'no_show'];

const SELECT = `
  SELECT a.*, p.name AS patient_name, p.code AS patient_code, p.phone AS patient_phone,
         u.name AS doctor_name, s.name AS service_name, s.price AS service_price,
         (SELECT id FROM invoices i WHERE i.appointment_id = a.id AND i.status != 'cancelled' LIMIT 1) AS invoice_id
  FROM appointments a
  JOIN patients p ON p.id = a.patient_id
  LEFT JOIN users u ON u.id = a.doctor_id
  LEFT JOIN services s ON s.id = a.service_id`;

function getOne(id) {
  return db.prepare(`${SELECT} WHERE a.id = ?`).get(id);
}

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.date) { where.push('a.date = ?'); params.push(req.query.date); }
  if (req.query.from) { where.push('a.date >= ?'); params.push(req.query.from); }
  if (req.query.to) { where.push('a.date <= ?'); params.push(req.query.to); }
  if (req.query.status) { where.push('a.status = ?'); params.push(req.query.status); }
  if (req.query.patient_id) { where.push('a.patient_id = ?'); params.push(req.query.patient_id); }
  // Doctors only see their own appointments.
  if (req.user.role === 'doctor') { where.push('a.doctor_id = ?'); params.push(req.user.id); }
  else if (req.query.doctor_id) { where.push('a.doctor_id = ?'); params.push(req.query.doctor_id); }
  const sql = `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.date, a.time LIMIT 1000`;
  res.json(db.prepare(sql).all(...params));
});

r.get('/:id', h((req, res) => {
  const a = getOne(req.params.id);
  if (!a) throw new HttpError(404, 'Appointment not found');
  if (req.user.role === 'doctor' && a.doctor_id !== req.user.id) throw new HttpError(403, 'Not your appointment');
  res.json(a);
}));

r.post('/', allow('receptionist', 'manager', 'sales'), h((req, res) => {
  required(req.body, ['patient_id', 'doctor_id', 'date', 'time']);
  const clash = db.prepare(
    `SELECT id FROM appointments WHERE doctor_id = ? AND date = ? AND time = ? AND status NOT IN ('cancelled','no_show')`
  ).get(req.body.doctor_id, req.body.date, req.body.time);
  if (clash) throw new HttpError(409, 'Doctor already has an appointment at this time');
  const info = db.prepare(`
    INSERT INTO appointments (patient_id, doctor_id, service_id, date, time, reason, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    req.body.patient_id, req.body.doctor_id, req.body.service_id || null,
    req.body.date, req.body.time, req.body.reason || null, req.user.id);
  // A product-only customer who books a visit becomes a patient.
  db.prepare(`UPDATE patients SET kind = 'patient', code = 'BP' || printf('%05d', id) WHERE id = ? AND kind = 'customer'`).run(req.body.patient_id);
  res.status(201).json(getOne(info.lastInsertRowid));
}));

r.put('/:id', allow('receptionist', 'doctor', 'manager'), h((req, res) => {
  const existing = getOne(req.params.id);
  if (!existing) throw new HttpError(404, 'Appointment not found');
  let fields;
  if (req.user.role === 'doctor') {
    if (existing.doctor_id !== req.user.id) throw new HttpError(403, 'Not your appointment');
    fields = ['status', 'diagnosis', 'prescription', 'notes'];
  } else {
    fields = ['patient_id', 'doctor_id', 'service_id', 'date', 'time', 'status', 'reason', 'diagnosis', 'prescription', 'notes'];
  }
  const data = pick(req.body, fields);
  if (data.status && !STATUSES.includes(data.status)) throw new HttpError(400, 'Invalid status');
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE appointments SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  res.json(getOne(req.params.id));
}));

r.delete('/:id', allow(), h((req, res) => {
  db.prepare('DELETE FROM appointments WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

export default r;
