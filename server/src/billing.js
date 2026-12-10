/**
 * Billing rules: GST calculation and barcode-only product billing.
 *
 * Everything the clinic may want to change lives in the `billing` setting (Settings → Billing & GST),
 * so going live means changing settings, not code:
 *   gst_enabled        charge GST on invoices (per-item HSN/SAC + rate)
 *   prices_include_gst item prices already include GST (GST is taken out of the price, not added on top)
 *   state, state_code  the clinic's GST state; a patient GSTIN from another state makes the bill IGST
 *   require_scan       products/medicines can only be billed by scanning their barcode
 *   demo_scanner       allow the on-screen demo scanner (turn off once real scanners are in use)
 */
import { getSetting, setSetting } from './db.js';
import { HttpError, round2 } from './util.js';

export const DEFAULT_BILLING = {
  gst_enabled: true,
  prices_include_gst: false,
  state: 'Tamil Nadu',
  state_code: '33',
  require_scan: true,
  demo_scanner: true,
};

export const GST_RATES = [0, 5, 12, 18, 28];

/** Where a scan came from. Real devices: 'scanner' (USB/Bluetooth gun) and 'camera' (phone camera). */
export const SCAN_SOURCES = ['scanner', 'camera', 'demo'];

export const billingConfig = () => ({ ...DEFAULT_BILLING, ...getSetting('billing', {}) });

export function saveBillingConfig(body) {
  const cur = billingConfig();
  const next = { ...cur };
  for (const k of ['gst_enabled', 'prices_include_gst', 'require_scan', 'demo_scanner']) if (k in body) next[k] = !!body[k];
  if ('state' in body) next.state = String(body.state || '').trim();
  if ('state_code' in body) {
    const sc = String(body.state_code || '').trim();
    if (sc && !/^\d{2}$/.test(sc)) throw new HttpError(400, 'State code must be 2 digits (e.g. 33 for Tamil Nadu)');
    next.state_code = sc;
  }
  setSetting('billing', next);
  return next;
}

export function validRate(rate) {
  const n = Number(rate);
  if (!GST_RATES.includes(n)) throw new HttpError(400, `GST rate must be one of ${GST_RATES.join(', ')}%`);
  return n;
}

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export function checkGstin(gstin) {
  const g = String(gstin || '').trim().toUpperCase();
  if (!g) return '';
  if (!GSTIN_RE.test(g)) throw new HttpError(400, 'GSTIN looks wrong. It should be 15 characters, e.g. 33ABCDE1234F1Z5');
  return g;
}

/** A bill is inter-state (IGST) only when the patient gives a GSTIN registered in another state. */
export function isInterstate(patientGstin, cfg = billingConfig()) {
  return !!patientGstin && !!cfg.state_code && patientGstin.slice(0, 2) !== cfg.state_code;
}

/**
 * Work out every line's taxable value and GST, and the invoice totals.
 * lines: [{ qty, unit_price, gst_rate }]. The bill discount is shared across lines in proportion to their amount.
 * Same maths runs in the browser (client/src/billing.js) for the live preview.
 */
export function computeInvoice(lines, discount, { enabled, inclusive, interstate }) {
  const amounts = lines.map((l) => round2(l.qty * l.unit_price));
  const subtotal = round2(amounts.reduce((s, a) => s + a, 0));
  const disc = Math.min(Math.max(round2(discount), 0), subtotal);
  let left = disc;
  const out = lines.map((l, i) => {
    const share = i === lines.length - 1 ? left : round2(subtotal ? (disc * amounts[i]) / subtotal : 0);
    left = round2(left - share);
    const net = round2(amounts[i] - share);
    const rate = enabled ? Number(l.gst_rate) || 0 : 0;
    const taxable = inclusive ? round2(net / (1 + rate / 100)) : net;
    const gst = inclusive ? round2(net - taxable) : round2((net * rate) / 100);
    return { ...l, amount: amounts[i], gst_rate: rate, taxable, gst_amount: gst };
  });
  const tax = round2(out.reduce((s, l) => s + l.gst_amount, 0));
  const taxable = round2(out.reduce((s, l) => s + l.taxable, 0));
  const igst = interstate ? tax : 0;
  const cgst = interstate ? 0 : round2(tax / 2);
  const sgst = interstate ? 0 : round2(tax - cgst);
  const total = round2(subtotal - disc + (inclusive ? 0 : tax));
  return { lines: out, subtotal, discount: disc, taxable, tax, cgst, sgst, igst, total,
    tax_percent: taxable ? round2((tax / taxable) * 100) : 0 };
}
