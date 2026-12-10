import { Router } from 'express';
import { db, tx, today, logStock } from '../db.js';
import { allow } from '../auth.js';
import { h, required, HttpError, round2 } from '../util.js';
import { billingConfig, checkGstin, computeInvoice, isInterstate, SCAN_SOURCES, validRate } from '../billing.js';

const r = Router();
r.use(allow('receptionist', 'pharmacist', 'manager'));

function statusFor(total, paid) {
  if (paid <= 0) return 'unpaid';
  if (paid + 0.005 >= total) return 'paid';
  return 'partial';
}

function getFull(id) {
  const inv = db.prepare(`
    SELECT i.*, p.name AS patient_name, p.code AS patient_code, p.phone AS patient_phone,
           p.address AS patient_address, u.name AS created_by_name
    FROM invoices i
    JOIN patients p ON p.id = i.patient_id
    LEFT JOIN users u ON u.id = i.created_by
    WHERE i.id = ?`).get(id);
  if (!inv) return null;
  inv.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id').all(id);
  inv.payments = db.prepare(`
    SELECT pm.*, u.name AS created_by_name FROM payments pm
    LEFT JOIN users u ON u.id = pm.created_by WHERE invoice_id = ? ORDER BY pm.id`).all(id);
  return inv;
}

r.get('/', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('i.status = ?'); params.push(req.query.status); }
  if (req.query.from) { where.push('i.date >= ?'); params.push(req.query.from); }
  if (req.query.to) { where.push('i.date <= ?'); params.push(req.query.to); }
  if (req.query.q) {
    where.push('(p.name LIKE ? OR i.number LIKE ? OR p.phone LIKE ?)');
    const q = `%${req.query.q}%`;
    params.push(q, q, q);
  }
  res.json(db.prepare(`
    SELECT i.*, p.name AS patient_name, p.code AS patient_code
    FROM invoices i JOIN patients p ON p.id = i.patient_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY i.date DESC, i.id DESC LIMIT 1000`).all(...params));
});

r.get('/config', (req, res) => res.json(billingConfig()));

// Look up a scanned barcode before it is added to a bill.
r.get('/scan/:code', h((req, res) => {
  const m = db.prepare('SELECT * FROM medicines WHERE barcode = ? COLLATE NOCASE').get(String(req.params.code).trim());
  if (!m) throw new HttpError(404, `No product with barcode ${req.params.code}`);
  if (m.stock <= 0) throw new HttpError(400, `${m.name} is out of stock`);
  res.json(m);
}));

r.post('/', h((req, res) => {
  required(req.body, ['patient_id']);
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length) throw new HttpError(400, 'Add at least one item');
  if (!db.prepare('SELECT id FROM patients WHERE id = ?').get(req.body.patient_id)) {
    throw new HttpError(400, 'Patient not found');
  }
  if (req.body.appointment_id) {
    const existing = db.prepare(`SELECT number FROM invoices WHERE appointment_id = ? AND status != 'cancelled'`).get(req.body.appointment_id);
    if (existing) throw new HttpError(409, `This appointment is already billed (${existing.number})`);
  }
  const cfg = billingConfig();
  const paymentType = req.body.payment_type === 'part' ? 'part' : 'full';
  const patientGstin = checkGstin(req.body.patient_gstin);
  const interstate = cfg.gst_enabled && isInterstate(patientGstin, cfg);

  const id = tx(() => {
    const raw = items.map((it) => {
      const qty = Number(it.qty) || 1;
      if (qty <= 0) throw new HttpError(400, 'Quantity must be positive');
      let description = it.description;
      let price = it.unit_price !== undefined && it.unit_price !== '' ? Number(it.unit_price) : null;
      let hsnSac = null;
      let rate = 0;
      let barcode = null;
      let scanSource = null;

      if (it.item_type === 'service') {
        const s = db.prepare('SELECT * FROM services WHERE id = ?').get(it.item_id);
        if (!s) throw new HttpError(400, 'Service not found');
        description = description || s.name;
        if (price === null) price = s.price;
        hsnSac = s.sac; rate = s.gst_rate ?? 18;
      } else if (it.item_type === 'medicine') {
        const m = db.prepare('SELECT * FROM medicines WHERE id = ?').get(it.item_id);
        if (!m) throw new HttpError(400, 'Product not found');
        if (cfg.require_scan) {
          // Products can only be billed by scanning the barcode on the pack.
          if (!it.barcode || String(it.barcode).trim().toLowerCase() !== String(m.barcode || '').toLowerCase()) {
            throw new HttpError(400, `Scan the barcode of ${m.name} to bill it`);
          }
          if (!SCAN_SOURCES.includes(it.scan_source) || (it.scan_source === 'demo' && !cfg.demo_scanner)) {
            throw new HttpError(400, `${m.name} was not scanned with a barcode scanner`);
          }
        }
        if (m.stock < qty) throw new HttpError(400, `Not enough stock for ${m.name} (available: ${m.stock})`);
        db.prepare('UPDATE medicines SET stock = stock - ? WHERE id = ?').run(qty, m.id);
        logStock(m.id, -qty, 'sale', req.user.id, 'Billing');
        description = description || m.name;
        if (price === null) price = m.price;
        hsnSac = m.hsn; rate = m.gst_rate ?? 18;
        barcode = m.barcode; scanSource = it.barcode ? (it.scan_source || null) : null;
      } else {
        if (!description) throw new HttpError(400, 'Custom items need a description');
        it.item_type = 'other';
        hsnSac = it.hsn_sac || null;
        rate = it.gst_rate !== undefined && it.gst_rate !== '' ? validRate(it.gst_rate) : 18;
      }
      price = price ?? 0;
      if (price < 0) throw new HttpError(400, 'Price cannot be negative');
      return { item_type: it.item_type, item_id: it.item_id || null, description, qty, unit_price: price,
        hsn_sac: hsnSac, gst_rate: rate, barcode, scan_source: scanSource };
    });

    const t = computeInvoice(raw, req.body.discount, { enabled: cfg.gst_enabled, inclusive: cfg.prices_include_gst, interstate });
    const paid = Math.min(round2(req.body.paid_amount), t.total);
    if (paymentType === 'full' && paid + 0.005 < t.total) {
      throw new HttpError(400, `Full payment: collect the full ₹${t.total.toFixed(2)}, or choose Part payment`);
    }
    if (paymentType === 'part' && t.total > 0 && paid + 0.005 >= t.total) {
      throw new HttpError(400, 'The whole amount is being paid. Choose Full payment');
    }

    const info = db.prepare(`
      INSERT INTO invoices (patient_id, appointment_id, date, subtotal, discount, tax_percent, tax, total, paid, status, payment_method, notes, created_by,
                            payment_type, cgst, sgst, igst, interstate, patient_gstin, place_of_supply)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      req.body.patient_id, req.body.appointment_id || null, req.body.date || today(),
      t.subtotal, t.discount, t.tax_percent, t.tax, t.total, paid, statusFor(t.total, paid),
      req.body.payment_method || null, req.body.notes || null, req.user.id,
      paymentType, t.cgst, t.sgst, t.igst, interstate ? 1 : 0, patientGstin || null,
      interstate ? `State code ${patientGstin.slice(0, 2)}` : `${cfg.state} (${cfg.state_code})`);
    const invId = Number(info.lastInsertRowid);
    db.prepare('UPDATE invoices SET number = ? WHERE id = ?').run(`INV-${String(invId).padStart(5, '0')}`, invId);

    const ins = db.prepare(`INSERT INTO invoice_items (invoice_id, item_type, item_id, description, qty, unit_price, amount, hsn_sac, gst_rate, taxable, gst_amount, barcode, scan_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const l of t.lines) ins.run(invId, l.item_type, l.item_id, l.description, l.qty, l.unit_price, l.amount, l.hsn_sac, l.gst_rate, l.taxable, l.gst_amount, l.barcode, l.scan_source);

    if (paid > 0) {
      db.prepare('INSERT INTO payments (invoice_id, amount, method, created_by) VALUES (?, ?, ?, ?)')
        .run(invId, paid, req.body.payment_method || 'cash', req.user.id);
    }
    return invId;
  });

  res.status(201).json(getFull(id));
}));

r.get('/:id', h((req, res) => {
  const inv = getFull(req.params.id);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  res.json(inv);
}));

r.post('/:id/payments', h((req, res) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (inv.status === 'cancelled') throw new HttpError(400, 'Invoice is cancelled');
  const amount = round2(req.body.amount);
  const due = round2(inv.total - inv.paid);
  if (amount <= 0) throw new HttpError(400, 'Amount must be positive');
  if (amount > due + 0.005) throw new HttpError(400, `Amount exceeds balance due (${due})`);
  tx(() => {
    db.prepare('INSERT INTO payments (invoice_id, amount, method, created_by) VALUES (?, ?, ?, ?)')
      .run(inv.id, amount, req.body.method || 'cash', req.user.id);
    const paid = round2(inv.paid + amount);
    db.prepare('UPDATE invoices SET paid = ?, status = ?, payment_method = COALESCE(?, payment_method) WHERE id = ?')
      .run(paid, statusFor(inv.total, paid), req.body.method || null, inv.id);
  });
  res.json(getFull(inv.id));
}));

// Cancel an invoice and return dispensed medicines to stock. Admin only.
r.post('/:id/cancel', allow(), h((req, res) => {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (inv.status === 'cancelled') throw new HttpError(400, 'Already cancelled');
  tx(() => {
    const meds = db.prepare(`SELECT item_id, qty FROM invoice_items WHERE invoice_id = ? AND item_type = 'medicine'`).all(inv.id);
    for (const m of meds) {
      db.prepare('UPDATE medicines SET stock = stock + ? WHERE id = ?').run(m.qty, m.item_id);
      logStock(m.item_id, m.qty, 'return', req.user.id, inv.number, 'Invoice cancelled');
    }
    db.prepare(`UPDATE invoices SET status = 'cancelled' WHERE id = ?`).run(inv.id);
  });
  res.json(getFull(inv.id));
}));

export default r;
