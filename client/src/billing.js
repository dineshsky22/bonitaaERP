// Same GST maths as the server (server/src/billing.js), used for the live preview while billing.
// The server recalculates everything when the invoice is saved, so this only affects what is shown.
export const GST_RATES = [0, 5, 12, 18, 28];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function isInterstate(patientGstin, cfg) {
  const g = String(patientGstin || '').trim().toUpperCase();
  return g.length === 15 && !!cfg?.state_code && g.slice(0, 2) !== cfg.state_code;
}

export function computeInvoice(lines, discount, { enabled, inclusive, interstate }) {
  const amounts = lines.map((l) => r2((Number(l.qty) || 0) * (Number(l.unit_price) || 0)));
  const subtotal = r2(amounts.reduce((s, a) => s + a, 0));
  const disc = Math.min(Math.max(r2(discount), 0), subtotal);
  let left = disc;
  const out = lines.map((l, i) => {
    const share = i === lines.length - 1 ? left : r2(subtotal ? (disc * amounts[i]) / subtotal : 0);
    left = r2(left - share);
    const net = r2(amounts[i] - share);
    const rate = enabled ? Number(l.gst_rate) || 0 : 0;
    const taxable = inclusive ? r2(net / (1 + rate / 100)) : net;
    const gst = inclusive ? r2(net - taxable) : r2((net * rate) / 100);
    return { ...l, amount: amounts[i], taxable, gst_amount: gst };
  });
  const tax = r2(out.reduce((s, l) => s + l.gst_amount, 0));
  const taxable = r2(out.reduce((s, l) => s + l.taxable, 0));
  const cgst = interstate ? 0 : r2(tax / 2);
  return {
    lines: out, subtotal, discount: disc, taxable, tax, cgst, sgst: interstate ? 0 : r2(tax - cgst), igst: interstate ? tax : 0,
    total: r2(subtotal - disc + (inclusive ? 0 : tax)),
  };
}

/** GST summary rows grouped by rate, for the invoice footer. */
export function gstByRate(items, interstate) {
  const map = new Map();
  for (const it of items) {
    const k = Number(it.gst_rate) || 0;
    const row = map.get(k) || { rate: k, taxable: 0, gst: 0 };
    row.taxable = r2(row.taxable + (it.taxable ?? it.amount));
    row.gst = r2(row.gst + (it.gst_amount || 0));
    map.set(k, row);
  }
  return [...map.values()].sort((a, b) => a.rate - b.rate).map((r) => ({
    ...r, cgst: interstate ? 0 : r2(r.gst / 2), sgst: interstate ? 0 : r2(r.gst - r2(r.gst / 2)), igst: interstate ? r.gst : 0,
  }));
}
