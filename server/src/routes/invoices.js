import { Router } from 'express';
import { db, tx, today, logStock, raiseAlert, nowLocal } from '../db.js';
import { allow } from '../auth.js';
import { h, required, HttpError, round2 } from '../util.js';
import { alertRules } from './alerts.js';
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
    SELECT i.*, p.name AS patient_name, p.code AS patient_code, p.phone AS patient_phone, p.kind AS patient_kind,
           p.address AS patient_address, u.name AS created_by_name, cb.name AS consulted_by_name, db.name AS closed_by_name
    FROM invoices i
    JOIN patients p ON p.id = i.patient_id
    LEFT JOIN users u ON u.id = i.created_by
    LEFT JOIN users cb ON cb.id = i.consulted_by
    LEFT JOIN users db ON db.id = i.closed_by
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
  if (req.query.sale_type) { where.push('i.sale_type = ?'); params.push(req.query.sale_type); }
  if (req.query.from) { where.push('i.date >= ?'); params.push(req.query.from); }
  if (req.query.to) { where.push('i.date <= ?'); params.push(req.query.to); }
  if (req.query.q) {
    where.push('(p.name LIKE ? OR i.number LIKE ? OR p.phone LIKE ?)');
    const q = `%${req.query.q}%`;
    params.push(q, q, q);
  }
  res.json(db.prepare(`
    SELECT i.*, p.name AS patient_name, p.code AS patient_code, p.kind AS patient_kind, cb.name AS consulted_by_name, db.name AS closed_by_name
    FROM invoices i JOIN patients p ON p.id = i.patient_id
    LEFT JOIN users cb ON cb.id = i.consulted_by LEFT JOIN users db ON db.id = i.closed_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY i.date DESC, i.id DESC LIMIT 1000`).all(...params));
});

r.get('/config', (req, res) => res.json(billingConfig()));

/** A staff member picked on a bill: their id, or null when nobody was picked. */
function staffId(value) {
  if (value === undefined || value === null || value === '') return null;
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(value));
  if (!u) throw new HttpError(400, 'Staff member not found');
  return u.id;
}

/** Staff-wise sales for incentives: bills each person consulted on and closed, by bill date. Cancelled bills are left out. */
r.get('/by-staff', allow('manager'), h((req, res) => {
  const from = req.query.from || `${today().slice(0, 7)}-01`;
  const to = req.query.to || today();
  const bills = db.prepare(`SELECT i.id, i.number, i.date, i.total, i.paid, i.sale_type, i.consulted_by, i.closed_by, p.name AS patient_name
    FROM invoices i JOIN patients p ON p.id = i.patient_id WHERE i.status != 'cancelled' AND i.date BETWEEN ? AND ? ORDER BY i.date DESC, i.id DESC`).all(from, to);
  const sum = (list) => ({ count: list.length, billed: round2(list.reduce((s, b) => s + b.total, 0)), collected: round2(list.reduce((s, b) => s + b.paid, 0)) });
  const staff = db.prepare('SELECT id, name, title FROM users ORDER BY name').all().map((u) => ({
    ...u, consulted: sum(bills.filter((b) => b.consulted_by === u.id)), closed: sum(bills.filter((b) => b.closed_by === u.id)),
  })).filter((u) => u.consulted.count || u.closed.count).sort((a, b) => b.closed.collected - a.closed.collected || b.consulted.collected - a.consulted.collected);
  // Bills where a name is missing. A product purchase has no consultation.
  const missing = bills.filter((b) => !b.closed_by || (b.sale_type !== 'product' && !b.consulted_by));
  res.json({ from, to, total: sum(bills), staff, missing_count: missing.length, missing: missing.slice(0, 50) });
}));

function flagScan(req, key, title, message) {
  if (alertRules().product_check === false) return;
  raiseAlert({ key: `product_check:${key}:${today()}`, type: 'product_check', severity: 'high', title, message, link: '/inventory' });
}

// Look up a scanned barcode before it is added to a bill.
r.get('/scan/:code', h((req, res) => {
  const code = String(req.params.code).trim();
  const m = db.prepare('SELECT * FROM medicines WHERE barcode = ? COLLATE NOCASE').get(code);
  // A pack that is not clinic stock (unknown barcode, or none left in stock) may have been brought in from outside: tell the owner.
  if (!m) {
    flagScan(req, `unknown:${code}`, 'Unknown product scanned at billing',
      `${req.user.name} scanned barcode ${code} at billing at ${nowLocal().slice(11, 16)}. It is not in the clinic stock list, so it was not scanned in when it arrived. Check where this pack came from.`);
    throw new HttpError(404, `Barcode ${code} is not clinic stock, so it cannot be billed. The owner has been alerted. If it is a new delivery, scan it in at Inventory → Scan station first.`);
  }
  if (m.stock <= 0) {
    flagScan(req, `nostock:${m.id}`, `${m.name} scanned at billing with no stock`,
      `${req.user.name} scanned ${m.name} (${m.barcode}) at billing at ${nowLocal().slice(11, 16)}, but the clinic has 0 in stock. Either the delivery was not scanned in, or the pack came from outside.`);
    throw new HttpError(400, `${m.name} shows 0 in stock, so it cannot be billed. The owner has been alerted. If new packs arrived, scan them in at Inventory → Scan station first.`);
  }
  res.json(m);
}));

const last10 = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

/**
 * A product-only buyer is found by phone, or saved as a 'customer' (not a patient), so buying a product
 * is not counted as a consultation or a new patient.
 */
function productBuyer(body) {
  if (body.patient_id) {
    const p = db.prepare('SELECT id FROM patients WHERE id = ?').get(body.patient_id);
    if (!p) throw new HttpError(400, 'Customer not found');
    return p.id;
  }
  const name = String(body.customer?.name || '').trim();
  const phone = String(body.customer?.phone || '').trim();
  if (!name || last10(phone).length !== 10) throw new HttpError(400, "Enter the customer's name and 10-digit phone number");
  const existing = db.prepare('SELECT id, phone FROM patients').all().find((p) => last10(p.phone) === last10(phone));
  if (existing) return existing.id;
  const id = Number(db.prepare(`INSERT INTO patients (name, phone, kind, source) VALUES (?, ?, 'customer', 'product_purchase')`).run(name, phone).lastInsertRowid);
  db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BC${String(id).padStart(5, '0')}`, id);
  return id;
}

r.post('/', h((req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  // A bill with only products is a product sale, whatever was chosen, so a product purchase is never counted as a consultation.
  const onlyProducts = items.length > 0 && items.every((it) => it.item_type === 'medicine') && !req.body.appointment_id;
  const saleType = req.body.sale_type === 'product' || onlyProducts ? 'product' : 'treatment';
  if (!items.length) throw new HttpError(400, 'Add at least one item');
  if (saleType === 'product') {
    if (items.some((it) => it.item_type !== 'medicine')) throw new HttpError(400, 'A product purchase bill can only have products. Use a treatment bill for services.');
    if (req.body.appointment_id) throw new HttpError(400, 'An appointment is billed as a treatment bill');
  } else {
    required(req.body, ['patient_id']);
    if (!db.prepare('SELECT id FROM patients WHERE id = ?').get(req.body.patient_id)) {
      throw new HttpError(400, 'Patient not found');
    }
  }
  if (req.body.appointment_id) {
    const existing = db.prepare(`SELECT number FROM invoices WHERE appointment_id = ? AND status != 'cancelled'`).get(req.body.appointment_id);
    if (existing) throw new HttpError(409, `This appointment is already billed (${existing.number})`);
  }
  const cfg = billingConfig();
  const paymentType = req.body.payment_type === 'part' ? 'part' : 'full';
  const patientGstin = checkGstin(req.body.patient_gstin);
  const interstate = cfg.gst_enabled && isInterstate(patientGstin, cfg);
  const consultedBy = saleType === 'product' ? null : staffId(req.body.consulted_by);
  const closedBy = staffId(req.body.closed_by);

  const id = tx(() => {
    const patientId = saleType === 'product' ? productBuyer(req.body) : Number(req.body.patient_id);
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
                            payment_type, cgst, sgst, igst, interstate, patient_gstin, place_of_supply, sale_type, consulted_by, closed_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      patientId, req.body.appointment_id || null, req.body.date || today(),
      t.subtotal, t.discount, t.tax_percent, t.tax, t.total, paid, statusFor(t.total, paid),
      req.body.payment_method || null, req.body.notes || null, req.user.id,
      paymentType, t.cgst, t.sgst, t.igst, interstate ? 1 : 0, patientGstin || null,
      interstate ? `State code ${patientGstin.slice(0, 2)}` : `${cfg.state} (${cfg.state_code})`, saleType, consultedBy, closedBy);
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

/** Change who consulted / closed the deal. Owner and admin only, because incentives depend on it. */
r.put('/:id/staff', allow(), h((req, res) => {
  const inv = db.prepare('SELECT id, sale_type FROM invoices WHERE id = ?').get(req.params.id);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  db.prepare('UPDATE invoices SET consulted_by = ?, closed_by = ? WHERE id = ?')
    .run(inv.sale_type === 'product' ? null : staffId(req.body.consulted_by), staffId(req.body.closed_by), inv.id);
  res.json(getFull(inv.id));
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
