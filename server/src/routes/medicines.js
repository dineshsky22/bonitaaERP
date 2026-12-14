import { Router } from 'express';
import { db, tx, logStock } from '../db.js';
import { allow, isSuper } from '../auth.js';
import { h, required, pick, setClause, HttpError } from '../util.js';
import { validRate, billingConfig } from '../billing.js';

const r = Router();
const FIELDS = ['name', 'kind', 'category', 'barcode', 'unit', 'stock', 'reorder_level', 'price', 'expiry_date', 'supplier', 'hsn', 'gst_rate'];
const editors = allow('pharmacist', 'manager');

/**
 * Clinic rule: every product that comes into the clinic is scanned in, so only clinic stock can be billed and a pack
 * brought in from outside is caught at the billing scan. Staff can receive stock only by scanning the pack's barcode
 * (scanner gun or camera); the owner / admin can still correct stock by hand.
 */
function scannedIn(req, barcode) {
  if (isSuper(req.user)) return true;
  const src = req.body.scan_source;
  const okSource = src === 'scanner' || src === 'camera' || (src === 'demo' && billingConfig().demo_scanner);
  return okSource && !!barcode && String(req.body.scanned_barcode || '').trim().toLowerCase() === String(barcode).toLowerCase();
}

/** Generate an internal EAN-style code when an item has no manufacturer barcode. */
function nextBarcode() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM medicines').get().n + 1;
  return `BN${String(Date.now()).slice(-6)}${String(n).padStart(4, '0')}`;
}

r.get('/', (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  let sql = 'SELECT * FROM medicines WHERE (name LIKE ? OR category LIKE ? OR barcode LIKE ?)';
  const params = [q, q, q];
  if (req.query.low) sql += ' AND stock <= reorder_level';
  if (req.query.kind) { sql += ' AND kind = ?'; params.push(req.query.kind); }
  res.json(db.prepare(sql + ' ORDER BY name').all(...params));
});

r.get('/barcode/:code', h((req, res) => {
  const m = db.prepare('SELECT * FROM medicines WHERE barcode = ?').get(req.params.code.trim());
  if (!m) throw new HttpError(404, `No item with barcode ${req.params.code}`);
  res.json(m);
}));

r.get('/movements', (req, res) => {
  const params = [];
  let where = '';
  if (req.query.medicine_id) { where = 'WHERE sm.medicine_id = ?'; params.push(req.query.medicine_id); }
  res.json(db.prepare(`
    SELECT sm.*, m.name AS item_name, m.unit, u.name AS user_name
    FROM stock_movements sm JOIN medicines m ON m.id = sm.medicine_id
    LEFT JOIN users u ON u.id = sm.user_id
    ${where} ORDER BY sm.id DESC LIMIT 200`).all(...params));
});

r.post('/', editors, h((req, res) => {
  required(req.body, ['name', 'price']);
  const data = pick(req.body, FIELDS);
  data.gst_rate = data.gst_rate === undefined || data.gst_rate === '' ? (data.kind === 'medicine' ? 5 : 18) : validRate(data.gst_rate);
  if (!data.hsn) data.hsn = data.kind === 'medicine' ? '3004' : data.kind === 'product' ? '3304' : '3005';
  if (!data.barcode) data.barcode = nextBarcode();
  if (Number(data.stock) > 0 && !scannedIn(req, data.barcode)) {
    throw new HttpError(400, 'Stock can only be added by scanning the packs. Save the item with 0 stock, then scan each pack in at Inventory → Scan station.');
  }
  const keys = Object.keys(data);
  const id = tx(() => {
    const info = db.prepare(
      `INSERT INTO medicines (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
    ).run(...keys.map((k) => data[k]));
    const newId = Number(info.lastInsertRowid);
    if (Number(data.stock) > 0) logStock(newId, Number(data.stock), 'in', req.user.id, 'Opening stock');
    return newId;
  });
  res.status(201).json(db.prepare('SELECT * FROM medicines WHERE id = ?').get(id));
}));

r.put('/:id', editors, h((req, res) => {
  const data = pick(req.body, FIELDS.filter((f) => f !== 'stock'));
  // Changing a barcode could let an outside pack pass as clinic stock, so only the owner / admin can do it.
  if (data.barcode !== undefined && !isSuper(req.user)) {
    const cur = db.prepare('SELECT barcode FROM medicines WHERE id = ?').get(req.params.id);
    if (cur && String(cur.barcode || '') !== String(data.barcode || '')) throw new HttpError(403, 'Only the owner or admin can change a barcode');
    delete data.barcode;
  }
  if (data.gst_rate === '' || data.gst_rate === null) delete data.gst_rate;
  else if (data.gst_rate !== undefined) data.gst_rate = validRate(data.gst_rate);
  if (Object.keys(data).length) {
    const { sql, values } = setClause(data);
    db.prepare(`UPDATE medicines SET ${sql} WHERE id = ?`).run(...values, req.params.id);
  }
  const m = db.prepare('SELECT * FROM medicines WHERE id = ?').get(req.params.id);
  if (!m) throw new HttpError(404, 'Item not found');
  res.json(m);
}));

/**
 * Stock in/out. qty > 0 adds stock, qty < 0 removes it.
 * type: in (purchase received) | out (used in treatment / issued) | adjust (damaged, expired, count correction)
 */
r.post('/:id/adjust', allow('pharmacist', 'manager', 'doctor', 'staff', 'receptionist'), h((req, res) => {
  const qty = Math.trunc(Number(req.body.qty));
  if (!qty) throw new HttpError(400, 'Quantity must be a non-zero number');
  const type = ['in', 'out', 'adjust'].includes(req.body.type) ? req.body.type : qty > 0 ? 'in' : 'out';
  if (type === 'in' && !['owner', 'admin', 'pharmacist', 'manager'].includes(req.user.role)) {
    throw new HttpError(403, 'Only pharmacy or managers can receive stock');
  }
  const m = db.prepare('SELECT * FROM medicines WHERE id = ?').get(req.params.id);
  if (!m) throw new HttpError(404, 'Item not found');
  if (qty > 0 && !scannedIn(req, m.barcode)) {
    throw new HttpError(403, `Scan the barcode on each pack of ${m.name} to receive it (Inventory → Scan station)`);
  }
  if (m.stock + qty < 0) throw new HttpError(400, `Only ${m.stock} ${m.unit} of ${m.name} in stock`);
  tx(() => {
    db.prepare('UPDATE medicines SET stock = stock + ? WHERE id = ?').run(qty, m.id);
    logStock(m.id, qty, type, req.user.id, req.body.ref || null, req.body.note || null);
  });
  res.json(db.prepare('SELECT * FROM medicines WHERE id = ?').get(m.id));
}));

r.delete('/:id', allow(), h((req, res) => {
  db.prepare('DELETE FROM medicines WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

export default r;
