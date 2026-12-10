import { Router } from 'express';
import { db, tx, nowLocal, today } from '../db.js';
import { allow, requireIntegrationKey } from '../auth.js';
import { h, required, HttpError } from '../util.js';

const r = Router();
const editors = allow('manager');

function getSop(id) {
  const sop = db.prepare('SELECT * FROM sops WHERE id = ?').get(id);
  if (!sop) throw new HttpError(404, 'SOP not found');
  sop.steps = db.prepare('SELECT * FROM sop_steps WHERE sop_id = ? ORDER BY step_no').all(sop.id);
  return sop;
}

/** Parse pasted SOP text: first non-step line is the title; numbered / bulleted lines are steps. "(optional)" marks a step optional. */
export function parseSopText(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let title = null;
  const steps = [];
  for (const line of lines) {
    const m = line.match(/^(?:\d+[.)]|[-*•]|step\s*\d+[:.)-]?)\s*(.+)$/i);
    if (m) steps.push(m[1]);
    else if (!title) title = line.replace(/^#+\s*/, '');
    else steps.push(line);
  }
  return { title, steps: steps.map((s) => ({ text: s.replace(/\s*\(optional\)\s*$/i, ''), required: !/\(optional\)\s*$/i.test(s) })) };
}

/** Insert or update an SOP by code; bumps the version when its steps change. */
export function upsertSop({ code, title, department, description, frequency, steps }) {
  return tx(() => {
    const existing = code ? db.prepare('SELECT * FROM sops WHERE code = ?').get(code) : null;
    let id;
    if (existing) {
      const old = db.prepare('SELECT text, required FROM sop_steps WHERE sop_id = ? ORDER BY step_no').all(existing.id);
      const changed = JSON.stringify(old.map((s) => [s.text, !!s.required])) !== JSON.stringify(steps.map((s) => [s.text, s.required !== false]));
      db.prepare(`UPDATE sops SET title = ?, department = ?, description = ?, frequency = ?, version = version + ?, updated_at = ? WHERE id = ?`)
        .run(title || existing.title, department ?? existing.department, description ?? existing.description, frequency ?? existing.frequency,
          changed ? 1 : 0, nowLocal(), existing.id);
      id = existing.id;
      if (!changed) return id;
      db.prepare('DELETE FROM sop_steps WHERE sop_id = ?').run(id);
    } else {
      const n = db.prepare('SELECT COUNT(*) AS n FROM sops').get().n + 1;
      id = Number(db.prepare('INSERT INTO sops (code, title, department, description, frequency) VALUES (?, ?, ?, ?, ?)')
        .run(code || `SOP-${String(n).padStart(3, '0')}`, title, department || null, description || null, frequency || 'per_event').lastInsertRowid);
    }
    const ins = db.prepare('INSERT INTO sop_steps (sop_id, step_no, text, required) VALUES (?, ?, ?, ?)');
    steps.forEach((s, i) => ins.run(id, i + 1, s.text, s.required === false ? 0 : 1));
    return id;
  });
}

// External sync (e.g. from the SOP tool / Google Docs automation): POST { sops: [{ code, title, department, steps: [...] }] }
export const sopWebhook = Router();
sopWebhook.post('/', requireIntegrationKey, h((req, res) => {
  const list = Array.isArray(req.body.sops) ? req.body.sops : [];
  const ids = list.map((s) => upsertSop({ ...s, steps: (s.steps || []).map((x) => (typeof x === 'string' ? { text: x } : x)) }));
  res.json({ synced: ids.length, ids });
}));

r.get('/', (req, res) => {
  const t = today();
  res.json(db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM sop_steps st WHERE st.sop_id = s.id) AS step_count,
    (SELECT COUNT(*) FROM sop_runs sr WHERE sr.sop_id = s.id AND substr(sr.started_at,1,10) = ?) AS runs_today,
    (SELECT COUNT(*) FROM sop_runs sr WHERE sr.sop_id = s.id AND sr.completed_at IS NOT NULL) AS runs_completed
    FROM sops s ORDER BY s.department, s.title`).all(t));
});

r.get('/runs', (req, res) => {
  res.json(db.prepare(`SELECT sr.*, s.title, s.code, u.name AS user_name,
      (SELECT COUNT(*) FROM sop_steps st WHERE st.sop_id = sr.sop_id) AS step_count
    FROM sop_runs sr JOIN sops s ON s.id = sr.sop_id LEFT JOIN users u ON u.id = sr.user_id
    ${req.query.sop_id ? 'WHERE sr.sop_id = ?' : ''} ORDER BY sr.id DESC LIMIT 100`).all(...(req.query.sop_id ? [req.query.sop_id] : [])));
});

r.get('/:id', h((req, res) => res.json(getSop(req.params.id))));

r.post('/', editors, h((req, res) => {
  let { title, steps } = req.body;
  if (req.body.text) {
    const parsed = parseSopText(req.body.text);
    title = title || parsed.title;
    steps = parsed.steps;
  }
  if (!title) throw new HttpError(400, 'SOP needs a title');
  if (!Array.isArray(steps) || !steps.length) throw new HttpError(400, 'SOP needs at least one step');
  const id = upsertSop({ ...req.body, title, steps: steps.map((s) => (typeof s === 'string' ? { text: s } : s)) });
  res.status(201).json(getSop(id));
}));

r.delete('/:id', allow(), h((req, res) => {
  db.prepare('DELETE FROM sops WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

/** Run a checklist. */
r.post('/:id/runs', h((req, res) => {
  const sop = getSop(req.params.id);
  const info = db.prepare('INSERT INTO sop_runs (sop_id, user_id, ref) VALUES (?, ?, ?)').run(sop.id, req.user.id, req.body.ref || null);
  res.status(201).json({ ...db.prepare('SELECT * FROM sop_runs WHERE id = ?').get(info.lastInsertRowid), steps: sop.steps });
}));

r.put('/runs/:runId', h((req, res) => {
  const run = db.prepare('SELECT * FROM sop_runs WHERE id = ?').get(req.params.runId);
  if (!run) throw new HttpError(404, 'Checklist not found');
  if (run.completed_at) throw new HttpError(400, 'Checklist already completed');
  const sop = getSop(run.sop_id);
  const checked = Array.isArray(req.body.checked) ? req.body.checked.map(Number) : JSON.parse(run.checked);
  let completedAt = null;
  if (req.body.complete) {
    const missing = sop.steps.filter((s) => s.required && !checked.includes(s.id));
    if (missing.length) throw new HttpError(400, `Required steps not done: ${missing.map((s) => s.step_no).join(', ')}`);
    completedAt = nowLocal();
  }
  db.prepare('UPDATE sop_runs SET checked = ?, completed_at = ? WHERE id = ?').run(JSON.stringify(checked), completedAt, run.id);
  res.json(db.prepare('SELECT * FROM sop_runs WHERE id = ?').get(run.id));
}));

export default r;
