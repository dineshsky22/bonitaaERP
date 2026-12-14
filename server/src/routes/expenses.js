import { Router } from 'express';
import { db, today } from '../db.js';
import { allow } from '../auth.js';
import { h, required, pick, setClause, HttpError, round2 } from '../util.js';

/**
 * Clinic spending ("how we spend"), compared with the money collected from bills.
 * with_bill: 1 = paid against a vendor bill / GST invoice, 0 = paid without a bill (cash, petty spends).
 */
export const EXPENSE_CATEGORIES = [
  'Rent', 'Salaries', 'Products & consumables', 'Machine service & repairs', 'Electricity & water',
  'Marketing', 'Housekeeping', 'Staff welfare', 'Software & internet', 'Miscellaneous',
];
const FIELDS = ['date', 'category', 'description', 'vendor', 'amount', 'gst_amount', 'with_bill', 'bill_no', 'payment_method'];

const r = Router();
r.use(allow('manager'));

const monthOf = (d) => d.slice(0, 7);
const monthRange = (month) => [`${month}-01`, `${month}-31`];

function clean(body, partial = false) {
  const data = pick(body, FIELDS);
  if (!partial || data.category !== undefined) {
    if (!EXPENSE_CATEGORIES.includes(data.category)) throw new HttpError(400, 'Choose a category from the list');
  }
  if (!partial || data.amount !== undefined) {
    data.amount = round2(data.amount);
    if (!(data.amount > 0)) throw new HttpError(400, 'Amount must be more than 0');
  }
  if (data.gst_amount !== undefined) {
    data.gst_amount = round2(data.gst_amount || 0);
    if (data.gst_amount < 0) throw new HttpError(400, 'GST cannot be negative');
  }
  if (data.with_bill !== undefined) data.with_bill = data.with_bill === true || data.with_bill === 1 || data.with_bill === '1' ? 1 : 0;
  if (data.with_bill === 0) { data.gst_amount = 0; data.bill_no = null; }
  if (data.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(data.date))) throw new HttpError(400, 'Date must be YYYY-MM-DD');
  return data;
}

r.get('/categories', (req, res) => res.json(EXPENSE_CATEGORIES));

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  const [from, to] = req.query.month ? monthRange(req.query.month) : [req.query.from, req.query.to];
  if (from) { where.push('e.date >= ?'); params.push(from); }
  if (to) { where.push('e.date <= ?'); params.push(to); }
  if (req.query.category) { where.push('e.category = ?'); params.push(req.query.category); }
  if (req.query.with_bill === '1' || req.query.with_bill === '0') { where.push('e.with_bill = ?'); params.push(Number(req.query.with_bill)); }
  res.json(db.prepare(`
    SELECT e.*, u.name AS created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY e.date DESC, e.id DESC LIMIT 1000`).all(...params));
});

/** One month: money in (collections) vs money out (spends), with-bill vs without-bill split, and by category. */
r.get('/summary', (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : monthOf(today());
  const [from, to] = monthRange(month);
  const one = (sql, ...p) => Object.values(db.prepare(sql).get(...p))[0] ?? 0;

  const collected = one(`SELECT COALESCE(SUM(pm.amount), 0) FROM payments pm JOIN invoices i ON i.id = pm.invoice_id
    WHERE pm.date BETWEEN ? AND ? AND i.status != 'cancelled'`, from, to);
  const bySale = db.prepare(`SELECT i.sale_type, COALESCE(SUM(pm.amount), 0) AS amount FROM payments pm JOIN invoices i ON i.id = pm.invoice_id
    WHERE pm.date BETWEEN ? AND ? AND i.status != 'cancelled' GROUP BY i.sale_type`).all(from, to);
  const spend = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total, COALESCE(SUM(CASE WHEN with_bill = 1 THEN amount END), 0) AS with_bill,
    COALESCE(SUM(CASE WHEN with_bill = 0 THEN amount END), 0) AS without_bill, COALESCE(SUM(gst_amount), 0) AS gst, COUNT(*) AS count
    FROM expenses WHERE date BETWEEN ? AND ?`).get(from, to);
  const byCategory = db.prepare(`SELECT category, SUM(amount) AS amount, SUM(CASE WHEN with_bill = 1 THEN amount ELSE 0 END) AS with_bill,
    SUM(CASE WHEN with_bill = 0 THEN amount ELSE 0 END) AS without_bill, COUNT(*) AS count
    FROM expenses WHERE date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC`).all(from, to);

  // Last 6 months, money in vs money out
  const months = [];
  const d = new Date(`${month}-01T00:00:00`);
  for (let i = 5; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    const [f, t] = monthRange(key);
    const inn = one(`SELECT COALESCE(SUM(pm.amount), 0) FROM payments pm JOIN invoices i ON i.id = pm.invoice_id
      WHERE pm.date BETWEEN ? AND ? AND i.status != 'cancelled'`, f, t);
    const out = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total, COALESCE(SUM(CASE WHEN with_bill = 0 THEN amount END), 0) AS without_bill
      FROM expenses WHERE date BETWEEN ? AND ?`).get(f, t);
    months.push({ month: key, collected: round2(inn), spent: round2(out.total), without_bill: round2(out.without_bill), net: round2(inn - out.total) });
  }

  res.json({
    month,
    collected: round2(collected),
    collected_treatment: round2(bySale.find((x) => x.sale_type === 'treatment')?.amount || 0),
    collected_product: round2(bySale.find((x) => x.sale_type === 'product')?.amount || 0),
    spent: round2(spend.total),
    spent_with_bill: round2(spend.with_bill),
    spent_without_bill: round2(spend.without_bill),
    gst_paid: round2(spend.gst),
    count: spend.count,
    net: round2(collected - spend.total),
    by_category: byCategory.map((c) => ({ ...c, amount: round2(c.amount), with_bill: round2(c.with_bill), without_bill: round2(c.without_bill) })),
    months,
  });
});

r.post('/', h((req, res) => {
  required(req.body, ['date', 'category', 'amount']);
  const data = clean(req.body);
  if (data.with_bill === undefined) data.with_bill = 1;
  data.created_by = req.user.id;
  const keys = Object.keys(data);
  const info = db.prepare(`INSERT INTO expenses (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => data[k]));
  res.status(201).json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(info.lastInsertRowid)));
}));

r.put('/:id', h((req, res) => {
  if (!db.prepare('SELECT id FROM expenses WHERE id = ?').get(req.params.id)) throw new HttpError(404, 'Expense not found');
  const data = clean(req.body, true);
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE expenses SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  res.json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id));
}));

// Deleting a spend record is for the owner / admin only.
r.delete('/:id', allow(), h((req, res) => {
  const n = db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id).changes;
  if (!n) throw new HttpError(404, 'Expense not found');
  res.json({ ok: true });
}));

export default r;
