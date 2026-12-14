import { Router } from 'express';
import { db } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';

const r = Router();
const FIELDS = ['name', 'gender', 'dob', 'phone', 'email', 'address', 'blood_group', 'allergies', 'notes', 'source'];

// ?kind=customer lists product-only buyers, ?kind=all lists everyone; the default is patients only.
r.get('/', (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  const kind = ['customer', 'all'].includes(req.query.kind) ? req.query.kind : 'patient';
  const rows = db.prepare(`
    SELECT p.*,
      (SELECT MAX(date) FROM appointments a WHERE a.patient_id = p.id AND a.status = 'completed') AS last_visit
    FROM patients p
    WHERE (p.name LIKE ? OR p.phone LIKE ? OR p.code LIKE ?)${kind === 'all' ? '' : ' AND p.kind = ?'}
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT 500`).all(q, q, q, ...(kind === 'all' ? [] : [kind]));
  res.json(rows);
});

r.get('/:id', h((req, res) => {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!patient) throw new HttpError(404, 'Patient not found');
  patient.appointments = db.prepare(`
    SELECT a.*, u.name AS doctor_name, s.name AS service_name
    FROM appointments a
    LEFT JOIN users u ON u.id = a.doctor_id
    LEFT JOIN services s ON s.id = a.service_id
    WHERE a.patient_id = ? ORDER BY a.date DESC, a.time DESC`).all(patient.id);
  patient.invoices = db.prepare(
    'SELECT id, number, date, total, paid, status FROM invoices WHERE patient_id = ? ORDER BY date DESC, id DESC'
  ).all(patient.id);
  res.json(patient);
}));

r.post('/', allow('receptionist', 'doctor', 'manager', 'sales'), h((req, res) => {
  required(req.body, ['name', 'phone']);
  const data = pick(req.body, FIELDS);
  // Someone who earlier only bought products is registered as a patient on the same record.
  const digits = String(data.phone).replace(/\D/g, '').slice(-10);
  const customer = db.prepare(`SELECT id, phone FROM patients WHERE kind = 'customer'`).all().find((p) => String(p.phone).replace(/\D/g, '').slice(-10) === digits);
  if (customer) {
    const { sql, values } = setClause({ ...data, kind: 'patient', code: `BP${String(customer.id).padStart(5, '0')}` });
    db.prepare(`UPDATE patients SET ${sql} WHERE id = ?`).run(...values, customer.id);
    return res.status(201).json(db.prepare('SELECT * FROM patients WHERE id = ?').get(customer.id));
  }
  const keys = Object.keys(data);
  const info = db.prepare(
    `INSERT INTO patients (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
  ).run(...keys.map((k) => data[k]));
  const id = Number(info.lastInsertRowid);
  db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BP${String(id).padStart(5, '0')}`, id);
  res.status(201).json(db.prepare('SELECT * FROM patients WHERE id = ?').get(id));
}));

r.put('/:id', allow('receptionist', 'doctor', 'manager', 'sales'), h((req, res) => {
  const data = pick(req.body, FIELDS);
  if (data.name === null || data.phone === null) throw new HttpError(400, 'Name and phone cannot be empty');
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE patients SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  const p = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Patient not found');
  res.json(p);
}));

r.delete('/:id', allow(), h((req, res) => {
  const hasInvoices = db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE patient_id = ?').get(req.params.id).n;
  if (hasInvoices) throw new HttpError(400, 'Patient has invoices and cannot be deleted');
  db.prepare('DELETE FROM patients WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

export default r;
