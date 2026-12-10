/**
 * Revenue projections by quarter and year (Indian financial year, April–March).
 *
 * Method: trend line through the last 12 months of collections, times a month-of-year seasonal index,
 * times the owner's growth adjustment. Past periods show actual collections; the current month and
 * quarter show actual so far plus the projected remainder.
 *
 * Demo mode: while the ERP has less than 12 months of real billing, earlier months are filled with
 * clearly marked demo figures (setting `projection.demo_history`). Real months always replace demo
 * ones, so the page becomes fully real on its own as billing data builds up. Turn demo history off
 * in Settings → Billing & GST once real data is enough. Past monthly sales from the old billing software can be
 * loaded with PUT /api/reports/history ({ months: { "2025-04": 125000, ... } }); they count as real months.
 */
import { db, getSetting, setSetting, today } from './db.js';
import { round2 } from './util.js';

export const DEFAULT_PROJECTION = {
  demo_history: true,
  // Relative busyness of each calendar month (Jan..Dec), 1 = average. Wedding/festive season is busier.
  seasonality: [1.08, 1.0, 0.95, 0.9, 0.88, 0.9, 0.95, 1.0, 1.02, 1.1, 1.12, 1.1],
};
export const projectionConfig = () => ({ ...DEFAULT_PROJECTION, ...getSetting('projection', {}) });
export const saveProjectionConfig = (body) => {
  const next = { ...projectionConfig() };
  if ('demo_history' in body) next.demo_history = !!body.demo_history;
  setSetting('projection', next);
  return next;
};

const ym = (d) => d.slice(0, 7);
function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const monthIndex = (month) => Number(month.slice(5, 7)) - 1;
const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Financial year and quarter of a month: FY 2026-27 runs April 2026 to March 2027; Q1 = Apr–Jun. */
export function fyOf(month) {
  const y = Number(month.slice(0, 4));
  const m = monthIndex(month) + 1;
  const start = m >= 4 ? y : y - 1;
  return { fy: `FY ${start}-${String(start + 1).slice(2)}`, fyStart: start, q: Math.floor(((m + 8) % 12) / 3) + 1 };
}

/** Real collections and billed amounts per month. */
function realMonths() {
  const coll = db.prepare(`SELECT substr(p.date, 1, 7) AS m, SUM(p.amount) AS amt FROM payments p
    JOIN invoices i ON i.id = p.invoice_id WHERE i.status != 'cancelled' GROUP BY m`).all();
  const billed = db.prepare(`SELECT substr(date, 1, 7) AS m, SUM(total) AS amt FROM invoices WHERE status != 'cancelled' GROUP BY m`).all();
  const map = new Map();
  // Monthly totals imported from the clinic's old billing software (used only for months the ERP has no payments for).
  for (const [m, amt] of Object.entries(getSetting('revenue_history', {}))) map.set(m, { collected: round2(amt), billed: round2(amt), imported: true });
  for (const r of coll) map.set(r.m, { collected: round2(r.amt), billed: 0 });
  for (const r of billed) map.set(r.m, { ...(map.get(r.m) || { collected: 0 }), billed: round2(r.amt) });
  return map;
}

/** Deterministic demo figures for a month, so the demo looks the same on every reload. */
function demoMonth(month, base, season) {
  const back = (Number(month.slice(0, 4)) * 12 + monthIndex(month));
  const noise = 1 + (((back * 7919) % 17) - 8) / 100; // ±8%
  return round2(base * season[monthIndex(month)] * noise);
}

function linearFit(ys) {
  const n = ys.length;
  const xs = ys.map((_, i) => i);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0) || 1;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den;
  return { slope, intercept: my - slope * mx };
}

/**
 * Build the monthly series from 24 months back to the end of next financial year.
 * adjustPct: owner's what-if growth adjustment applied to projected figures (e.g. 10 = 10% more).
 */
export function revenueProjection({ adjustPct = 0 } = {}) {
  const cfg = projectionConfig();
  const season = cfg.seasonality;
  const now = today();
  const thisMonth = ym(now);
  const dayFrac = Math.min(Number(now.slice(8, 10)) / daysIn(thisMonth), 1);
  const real = realMonths();

  // History: the 24 complete months before this one.
  const first = addMonths(thisMonth, -24);
  const realFull = [...real.entries()].filter(([m]) => m < thisMonth && m >= first);
  const deseason = (m, v) => v / season[monthIndex(m)];
  // Demo base: the clinic's real level of business, de-seasoned; ₹1,00,000 a month if nothing yet.
  const realLevel = realFull.length ? realFull.reduce((s, [m, v]) => s + deseason(m, v.collected), 0) / realFull.length
    : real.get(thisMonth) ? deseason(thisMonth, real.get(thisMonth).collected / Math.max(dayFrac, 0.2)) : 100000;

  const history = [];
  for (let i = 0; i < 24; i++) {
    const m = addMonths(first, i);
    const r = real.get(m);
    if (r && r.collected > 0) history.push({ month: m, actual: r.collected, billed: r.billed, source: 'actual' });
    else if (cfg.demo_history) {
      // Demo business grows about 1.5% a month up to today's real level.
      const base = realLevel / 1.015 ** (24 - i);
      history.push({ month: m, actual: demoMonth(m, base, season), billed: null, source: 'demo' });
    } else history.push({ month: m, actual: 0, billed: r?.billed ?? 0, source: 'none' });
  }

  // Trend through the last 12 months, with seasonality taken out.
  const last12 = history.slice(-12);
  const usable = last12.filter((h) => h.source !== 'none');
  const fit = linearFit(usable.length >= 3 ? usable.map((h) => deseason(h.month, h.actual)) : [realLevel, realLevel, realLevel]);
  const offset = 12 - (usable.length >= 3 ? usable.length : 3);
  const adj = 1 + (Number(adjustPct) || 0) / 100;
  const projectAt = (k, m) => Math.max(0, round2((fit.intercept + fit.slope * (k - offset)) * season[monthIndex(m)] * adj));

  // Current month: actual so far + what is still expected to reach the projected month (never below zero). Then every month to the end of next FY.
  const { fyStart } = fyOf(thisMonth);
  const lastMonth = `${fyStart + 2}-03`;
  const months = history.map((h) => ({ ...h, projected: 0 }));
  for (let k = 12, m = thisMonth; m <= lastMonth; k++, m = addMonths(m, 1)) {
    const full = projectAt(k, m);
    if (m === thisMonth) {
      const soFar = real.get(m)?.collected || 0;
      months.push({ month: m, actual: soFar, billed: real.get(m)?.billed || 0, projected: round2(Math.max(full - soFar, 0)), source: 'current', full });
    } else months.push({ month: m, actual: 0, billed: null, projected: full, source: 'projected' });
  }

  // Roll up into quarters and financial years.
  const roll = (keyFn, labelFn) => {
    const map = new Map();
    for (const mo of months) {
      const k = keyFn(mo.month);
      const row = map.get(k) || { key: k, label: labelFn(mo.month), actual: 0, projected: 0, demo: false, months: 0 };
      row.actual = round2(row.actual + mo.actual);
      row.projected = round2(row.projected + mo.projected);
      row.demo = row.demo || mo.source === 'demo';
      row.months++;
      map.set(k, row);
    }
    return [...map.values()].map((r) => ({ ...r, total: round2(r.actual + r.projected),
      status: r.projected === 0 ? 'past' : r.actual > 0 ? 'current' : 'future' }));
  };
  const quarters = roll((m) => { const f = fyOf(m); return `${f.fyStart}-Q${f.q}`; }, (m) => { const f = fyOf(m); return `Q${f.q} FY${String(f.fyStart).slice(2)}-${String(f.fyStart + 1).slice(2)}`; })
    .filter((q) => q.months === 3 || q.status !== 'past');
  const years = roll((m) => fyOf(m).fy, (m) => fyOf(m).fy).filter((y) => y.months === 12 || y.status !== 'past');

  // Year-on-year change for each period against the same period a year earlier.
  const withYoY = (rows, back) => rows.map((r, i) => {
    const prev = rows[i - back];
    return { ...r, yoy: prev && prev.total ? round2(((r.total - prev.total) / prev.total) * 100) : null };
  });

  const dues = db.prepare(`SELECT COALESCE(SUM(total - paid), 0) AS d, COUNT(*) AS n FROM invoices WHERE status IN ('unpaid', 'partial')`).get();
  return {
    today: now,
    adjust_pct: Number(adjustPct) || 0,
    demo_history: cfg.demo_history,
    demo_months: history.filter((h) => h.source === 'demo').length,
    real_months: history.filter((h) => h.source === 'actual').length + (real.get(thisMonth) ? 1 : 0),
    trend_per_month: round2(fit.slope),
    months,
    quarters: withYoY(quarters, 4),
    years: withYoY(years, 1),
    outstanding: { amount: round2(dues.d), invoices: dues.n },
    method: 'Trend of the last 12 months of collections, adjusted for the usual busy and quiet months of the year.',
  };
}

/** Save past monthly sales from the old billing software: { 'YYYY-MM': amount }. */
export function importHistory(months) {
  const cur = getSetting('revenue_history', {});
  for (const [m, amt] of Object.entries(months || {})) {
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    const n = Number(amt);
    if (Number.isFinite(n) && n >= 0) cur[m] = round2(n); else delete cur[m];
  }
  setSetting('revenue_history', cur);
  return cur;
}
