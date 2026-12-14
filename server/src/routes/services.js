import { Router } from 'express';
import { db } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';
import { validRate } from '../billing.js';

const r = Router();
const FIELDS = ['name', 'category', 'price', 'duration_min', 'active', 'sac', 'gst_rate', 'price_note'];

r.get('/', (req, res) => {
  const where = req.query.all ? '' : 'WHERE active = 1';
  res.json(db.prepare(`SELECT * FROM services ${where} ORDER BY active DESC, category, name`).all());
});

r.post('/', allow(), h((req, res) => {
  required(req.body, ['name', 'price']);
  const rate = req.body.gst_rate === undefined || req.body.gst_rate === '' ? (req.body.category === 'Consultation' ? 0 : 18) : validRate(req.body.gst_rate);
  const info = db.prepare('INSERT INTO services (name, category, price, duration_min, sac, gst_rate, price_note) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(req.body.name, req.body.category || null, Number(req.body.price), Number(req.body.duration_min) || 30, req.body.sac || (req.body.category === 'Consultation' ? '999312' : '999722'), rate, String(req.body.price_note || '').trim() || null);
  res.status(201).json(db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid));
}));

r.put('/:id', allow(), h((req, res) => {
  const data = pick(req.body, FIELDS);
  if (data.active !== undefined) data.active = data.active ? 1 : 0;
  if (data.gst_rate === '' || data.gst_rate === null) delete data.gst_rate;
  else if (data.gst_rate !== undefined) data.gst_rate = validRate(data.gst_rate);
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE services SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  const s = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
  if (!s) throw new HttpError(404, 'Service not found');
  res.json(s);
}));

export default r;
