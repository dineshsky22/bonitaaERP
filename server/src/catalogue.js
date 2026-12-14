import { db, getSetting, setSetting } from './db.js';

/**
 * Bonitaa's service list and prices, as sent by the clinic (December 2026).
 * [name, category, price (₹), duration (min), price note]
 * Where the clinic gave a range or "or above", price is the starting price and the bill amount can be edited.
 * Durations were not in the list: they are estimates to confirm with the clinic.
 */
export const CLINIC_SERVICES = [
  // Consultations: not in the clinic's list yet; fees to confirm.
  ['Dermatology Consultation', 'Consultation', 500, 20, 'Fee to confirm'],
  ['Hair & Scalp Consultation', 'Consultation', 500, 20, 'Fee to confirm'],
  ['Follow-up Visit', 'Consultation', 0, 15, null],

  // Skin treatments
  ['PRP (Skin)', 'Skin', 5500, 45, 'Per session'],
  ['GFC (Skin)', 'Skin', 10800, 60, 'Per session'],
  ['Exosomes (Skin)', 'Skin', 15000, 45, 'Per session'],
  ['Q-Switch Laser', 'Skin', 5500, 30, 'Per session'],
  ['Laser Hair Reduction', 'Skin', 3000, 45, '₹3,000 to ₹9,000 depending on area'],
  ['Chemical Peel', 'Skin', 3000, 30, '₹3,000 to ₹4,600'],
  ['MNRF (Microneedling)', 'Skin', 10800, 60, 'Per session'],
  ['Hydrafacial', 'Skin', 4500, 60, 'Per session'],
  ['Cosmelan Peel with 1-month kit', 'Skin', 54000, 60, 'Includes 1-month home kit'],
  ['IV Glutathione', 'Skin', 6000, 45, 'Per session'],
  ['Skin Booster', 'Skin', 12000, 45, 'From ₹12,000'],
  ['COG Threads', 'Skin', 3000, 45, null],
  ['Mono Threads', 'Skin', 1800, 45, null],
  ['Micro Botox', 'Skin', 9999, 30, null],
  ['Fillers', 'Skin', 36000, 45, null],
  ['Microblading', 'Skin', 10000, 120, null],
  ['Ear Lobe Surgery', 'Skin', 12000, 60, null],
  ['Scar Revision', 'Skin', 12000, 60, null],

  // Hair treatments
  ['GFC (Hair)', 'Hair', 10800, 60, 'Per session'],
  ['Excel GFC', 'Hair', 15000, 60, 'Per session'],
  ['PRP (Hair)', 'Hair', 5400, 45, 'Per session'],
  ['Bio Pro PRP', 'Hair', 7200, 60, 'Per session'],
  ['Exosomes (Hair)', 'Hair', 15000, 45, 'Per session'],
  ['OHRS', 'Hair', 4800, 45, 'Per session'],
  ['ADT', 'Hair', 3500, 30, 'Per session'],
  ['Hair Transplant', 'Hair', 66000, 480, null],
  ['Beard Transplant', 'Hair', 66000, 480, null],
  ['Hair Transplant Unlimited with Beard', 'Hair', 99999, 480, null],
];

const VERSION = 1;

/**
 * Bring the services table in line with the clinic's list (runs once per catalogue version).
 * Services not in the list are switched off, not deleted, so old appointments and bills keep their names.
 */
export function loadClinicServices() {
  if (getSetting('services_catalogue_version', 0) >= VERSION) return;
  const names = CLINIC_SERVICES.map(([n]) => n);
  const find = db.prepare('SELECT id FROM services WHERE name = ?');
  const ins = db.prepare(`INSERT INTO services (name, category, price, duration_min, price_note, sac, gst_rate, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)`);
  const upd = db.prepare('UPDATE services SET category = ?, price = ?, duration_min = ?, price_note = ?, active = 1 WHERE id = ?');
  for (const [name, cat, price, mins, note] of CLINIC_SERVICES) {
    const consult = cat === 'Consultation';
    const row = find.get(name);
    if (row) upd.run(cat, price, mins, note, row.id);
    else ins.run(name, cat, price, mins, note, consult ? '999312' : '999722', consult ? 0 : 18);
  }
  const off = db.prepare('UPDATE services SET active = 0 WHERE id = ?');
  for (const s of db.prepare('SELECT id, name FROM services').all()) if (!names.includes(s.name)) off.run(s.id);
  setSetting('services_catalogue_version', VERSION);
}
