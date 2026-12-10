import { Router } from 'express';
import { db, today, shiftDays, nowLocal, getSetting, setSetting } from '../db.js';
import { allow } from '../auth.js';
import { h, required, HttpError } from '../util.js';

/** Next Wednesday that leaves at least 9 days of preparation (go-live = day 10). */
export function defaultGoLiveDate(from = today()) {
  let d = shiftDays(from, 9);
  while (new Date(d + 'T00:00:00').getDay() !== 3) d = shiftDays(d, 1);
  return d;
}

/** Day 1–10 lead up to go-live on a Wednesday; day 11 is the review the following Wednesday/Thursday. */
export const GOLIVE_TEMPLATE = [
  [1, 'Collect staff list, roles, reporting lines and salaries', 'Admin head'],
  [1, 'Confirm services, treatment prices and packages', 'Manager'],
  [2, 'Create user logins and roles; set up org chart', 'Admin head'],
  [2, 'Configure HR rules: shift timings, leave quota, probation & LOP rule (confirm with Nitin)', 'Manager'],
  [3, 'Import existing patients and revenue history', 'Sales head'],
  [3, 'Label stock with barcodes; enter opening stock', 'Pharmacy'],
  [4, 'Register machines and rooms; assign doctor rooms', 'Doctor head'],
  [4, 'Connect CCTV cameras to the AI box; set mic access per doctor room', 'IT / vendor'],
  [5, 'Connect IVR number, record the welcome greeting, test call logging', 'IT / vendor'],
  [5, 'Load SOPs as checklists (opening, closing, laser session)', 'Manager'],
  [6, 'Train front desk: appointments, barcode billing, GST invoices', 'Sales head'],
  [6, 'Train doctors & therapists: consult notes, machine timers', 'Doctor head'],
  [7, 'Train staff: attendance check-in, leave, tasks & time', 'Admin head'],
  [7, 'Set owner alerts and test the Claude assistant questions', 'Owner'],
  [8, 'Dry run: one full day in parallel with the current process', 'All'],
  [9, 'Fix issues from the dry run; final data check', 'Manager'],
  [10, 'GO LIVE (Wednesday): ERP is the only system from opening time', 'All'],
  [10, 'Owner reviews dashboard and alerts at end of day', 'Owner'],
  [11, 'Review meeting (following Wednesday/Thursday): adoption, missed follow-ups, alerts', 'Owner + Manager'],
  [11, 'Agree fixes and next modules; sign off go-live', 'Owner'],
];

export function seedGoLive() {
  if (db.prepare('SELECT COUNT(*) AS n FROM golive_tasks').get().n) return;
  const ins = db.prepare('INSERT INTO golive_tasks (day, title, owner) VALUES (?, ?, ?)');
  for (const [day, title, owner] of GOLIVE_TEMPLATE) ins.run(day, title, owner);
  if (!getSetting('golive_date')) setSetting('golive_date', defaultGoLiveDate());
}

const r = Router();

r.get('/', (req, res) => {
  const goLive = getSetting('golive_date', defaultGoLiveDate());
  const start = shiftDays(goLive, -9);
  const review = shiftDays(goLive, 7);
  const tasks = db.prepare('SELECT * FROM golive_tasks ORDER BY day, id').all();
  const days = [];
  for (let d = 1; d <= 11; d++) {
    const date = d <= 10 ? shiftDays(start, d - 1) : review;
    days.push({ day: d, date, label: d === 10 ? 'Go-live' : d === 11 ? 'Review' : `Day ${d}`, tasks: tasks.filter((t) => t.day === d) });
  }
  res.json({ go_live: goLive, start, review_dates: [review, shiftDays(review, 1)], days,
    done: tasks.filter((t) => t.done).length, total: tasks.length, today: today() });
});

r.put('/date', allow('manager'), h((req, res) => {
  required(req.body, ['go_live']);
  if (new Date(req.body.go_live + 'T00:00:00').getDay() !== 3) throw new HttpError(400, 'Go-live must be on a Wednesday');
  setSetting('golive_date', req.body.go_live);
  res.json({ ok: true });
}));

r.put('/tasks/:id', allow('manager'), h((req, res) => {
  if (req.body.done !== undefined) {
    db.prepare('UPDATE golive_tasks SET done = ?, done_at = ? WHERE id = ?').run(req.body.done ? 1 : 0, req.body.done ? nowLocal() : null, req.params.id);
  }
  if (req.body.owner !== undefined) db.prepare('UPDATE golive_tasks SET owner = ? WHERE id = ?').run(req.body.owner, req.params.id);
  res.json(db.prepare('SELECT * FROM golive_tasks WHERE id = ?').get(req.params.id));
}));

r.post('/tasks', allow('manager'), h((req, res) => {
  required(req.body, ['day', 'title']);
  const info = db.prepare('INSERT INTO golive_tasks (day, title, owner) VALUES (?, ?, ?)').run(Number(req.body.day), req.body.title, req.body.owner || null);
  res.status(201).json(db.prepare('SELECT * FROM golive_tasks WHERE id = ?').get(info.lastInsertRowid));
}));

export default r;
