/**
 * Doctor performance, combining consultation-room audio analysis (CCTV microphone) with ERP data.
 *
 * Audio: the CCTV / AI box records the consultation room microphone, transcribes it and sends one summary per
 * consultation to POST /api/integrations/cctv/consult-audio (x-api-key header). Only the scores and a short summary
 * are stored here, never the recording or the transcript. Until the real AI box is connected, demo summaries are
 * generated for completed appointments (source = 'demo'; turned off by the Demo data switch in Settings → GPS check-in).
 *
 * Score (0-100), weights editable in DEFAULT_WEIGHTS:
 *   consultation quality  explained treatment, aftercare, cost; took consent; answered questions; clarity; empathy
 *   patient time          average consultation length against the 8-20 minute target
 *   reliability           completed vs booked appointments (no-shows and cancellations lower it)
 *   conversion            consultations that led to a paid treatment within 30 days
 *   follow-through        tasks assigned to the doctor that were done on time
 */
import { db, getSetting, today, shiftDays } from './db.js';
import { HttpError, round2 } from './util.js';

export const DEFAULT_WEIGHTS = { quality: 40, time: 15, reliability: 15, conversion: 20, follow_through: 10 };
const TARGET_MIN = 8;
const TARGET_MAX = 20;

db.exec(`CREATE TABLE IF NOT EXISTS consult_audio (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  camera_id INTEGER REFERENCES cameras(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  doctor_talk_pct INTEGER,             -- share of speaking time (doctor vs patient)
  explained_treatment INTEGER NOT NULL DEFAULT 0,
  explained_aftercare INTEGER NOT NULL DEFAULT 0,
  explained_cost INTEGER NOT NULL DEFAULT 0,
  took_consent INTEGER NOT NULL DEFAULT 0,
  questions_asked INTEGER NOT NULL DEFAULT 0,     -- by the patient
  questions_answered INTEGER NOT NULL DEFAULT 0,
  clarity INTEGER,                     -- 0-100
  empathy INTEGER,                     -- 0-100
  interruptions INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  source TEXT NOT NULL DEFAULT 'ai',   -- ai | demo
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_consult_doctor ON consult_audio(doctor_id, date);`);

const bool = (v) => (v ? 1 : 0);
const pct = (v) => (v === null || v === undefined || v === '' ? null : Math.max(0, Math.min(100, Math.round(Number(v)))));

/** Save one consultation summary from the AI box. */
export function saveConsultAudio(b) {
  let doctorId = Number(b.doctor_id) || null;
  let appt = null;
  if (b.appointment_id) {
    appt = db.prepare('SELECT id, doctor_id, date FROM appointments WHERE id = ?').get(b.appointment_id);
    if (!appt) throw new HttpError(400, 'Appointment not found');
    doctorId = doctorId || appt.doctor_id;
  }
  if (!doctorId && b.camera_id) doctorId = db.prepare('SELECT doctor_id FROM cameras WHERE id = ?').get(b.camera_id)?.doctor_id;
  if (!doctorId) throw new HttpError(400, 'Send doctor_id, appointment_id or the camera_id of a consultation room');
  if (b.camera_id) {
    const cam = db.prepare('SELECT mic_enabled FROM cameras WHERE id = ?').get(b.camera_id);
    if (cam && !cam.mic_enabled) throw new HttpError(409, 'The microphone of this camera is switched off in the ERP');
  }
  const duration = Math.round(Number(b.duration_sec));
  if (!(duration > 0)) throw new HttpError(400, 'duration_sec is required');
  const info = db.prepare(`INSERT INTO consult_audio (appointment_id, doctor_id, camera_id, date, duration_sec, doctor_talk_pct, explained_treatment,
    explained_aftercare, explained_cost, took_consent, questions_asked, questions_answered, clarity, empathy, interruptions, summary, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    appt?.id ?? null, doctorId, b.camera_id || null, b.date || appt?.date || today(), duration, pct(b.doctor_talk_pct),
    bool(b.explained_treatment), bool(b.explained_aftercare), bool(b.explained_cost), bool(b.took_consent),
    Math.max(0, Number(b.questions_asked) || 0), Math.max(0, Number(b.questions_answered) || 0), pct(b.clarity), pct(b.empathy),
    Math.max(0, Number(b.interruptions) || 0), b.summary ? String(b.summary).slice(0, 500) : null, b.source === 'demo' ? 'demo' : 'ai');
  return { id: Number(info.lastInsertRowid) };
}

/** Quality of one consultation, 0-100. */
function consultQuality(c) {
  const checklist = (c.explained_treatment + c.explained_aftercare + c.explained_cost + c.took_consent) / 4 * 100;
  const answered = c.questions_asked ? Math.min(1, c.questions_answered / c.questions_asked) * 100 : 100;
  const parts = [checklist * 0.4, answered * 0.15, (c.clarity ?? 70) * 0.25, (c.empathy ?? 70) * 0.2];
  return Math.max(0, parts.reduce((s, v) => s + v, 0) - Math.min(c.interruptions, 5) * 2);
}

function timeScore(avgMin) {
  if (!avgMin) return null;
  if (avgMin >= TARGET_MIN && avgMin <= TARGET_MAX) return 100;
  const off = avgMin < TARGET_MIN ? TARGET_MIN - avgMin : avgMin - TARGET_MAX;
  return Math.max(0, 100 - off * 10);
}

/** Performance per doctor for a date range. */
export function doctorPerformance({ from, to } = {}) {
  const f = from || shiftDays(today(), -29);
  const t = to || today();
  const w = { ...DEFAULT_WEIGHTS, ...getSetting('doctor_score_weights', {}) };
  const doctors = db.prepare(`SELECT id, name, specialization, title FROM users WHERE role = 'doctor' AND active = 1 ORDER BY name`).all();
  return {
    from: f, to: t, weights: w, target_minutes: [TARGET_MIN, TARGET_MAX],
    doctors: doctors.map((d) => {
      const audio = db.prepare('SELECT * FROM consult_audio WHERE doctor_id = ? AND date BETWEEN ? AND ? ORDER BY date DESC, id DESC').all(d.id, f, t);
      const appts = db.prepare(`SELECT status, COUNT(*) AS n FROM appointments WHERE doctor_id = ? AND date BETWEEN ? AND ? AND date <= ? GROUP BY status`).all(d.id, f, t, today());
      const n = (s) => appts.find((a) => a.status === s)?.n || 0;
      const completed = n('completed');
      const booked = appts.reduce((s, a) => s + a.n, 0) - n('scheduled') - n('checked_in') - n('in_progress');
      // Conversion: completed consultations whose patient paid for a treatment (not a consultation) within 30 days.
      const conv = db.prepare(`SELECT COUNT(DISTINCT a.id) AS n FROM appointments a WHERE a.doctor_id = ? AND a.status = 'completed' AND a.date BETWEEN ? AND ?
        AND EXISTS (SELECT 1 FROM invoices i JOIN invoice_items ii ON ii.invoice_id = i.id LEFT JOIN services s ON s.id = ii.item_id AND ii.item_type = 'service'
          WHERE i.patient_id = a.patient_id AND i.status != 'cancelled' AND i.paid > 0 AND i.date BETWEEN a.date AND date(a.date, '+30 day')
          AND ii.item_type = 'service' AND COALESCE(s.category, '') != 'Consultation')`).get(d.id, f, t).n;
      const revenue = db.prepare(`SELECT COALESCE(SUM(i.total),0) AS n FROM invoices i JOIN appointments a ON a.id = i.appointment_id
        WHERE a.doctor_id = ? AND i.date BETWEEN ? AND ? AND i.status != 'cancelled'`).get(d.id, f, t).n;
      const tasks = db.prepare(`SELECT COUNT(*) AS total, SUM(status = 'done' AND (due_date IS NULL OR substr(completed_at,1,10) <= due_date)) AS on_time
        FROM tasks WHERE assigned_to = ? AND due_date BETWEEN ? AND ?`).get(d.id, f, t);

      const avg = (k) => (audio.length ? audio.reduce((s, c) => s + (c[k] ?? 0), 0) / audio.length : null);
      const rate = (k) => (audio.length ? Math.round((audio.filter((c) => c[k]).length / audio.length) * 100) : null);
      const avgMin = audio.length ? avg('duration_sec') / 60 : null;
      const parts = {
        quality: audio.length ? Math.round(audio.reduce((s, c) => s + consultQuality(c), 0) / audio.length) : null,
        time: timeScore(avgMin) === null ? null : Math.round(timeScore(avgMin)),
        reliability: booked ? Math.round((completed / booked) * 100) : null,
        conversion: completed ? Math.round((conv / completed) * 100) : null,
        follow_through: tasks.total ? Math.round(((tasks.on_time || 0) / tasks.total) * 100) : null,
      };
      const used = Object.entries(parts).filter(([, v]) => v !== null);
      const wsum = used.reduce((s, [k]) => s + w[k], 0);
      const score = wsum ? Math.round(used.reduce((s, [k, v]) => s + v * w[k], 0) / wsum) : null;

      // Weekly quality trend (last 6 weeks of the range).
      const weeks = [];
      for (let i = 5; i >= 0; i--) {
        const wTo = shiftDays(t, -7 * i);
        const wFrom = shiftDays(wTo, -6);
        const rows = audio.filter((c) => c.date >= wFrom && c.date <= wTo);
        weeks.push({ week_ending: wTo, consults: rows.length, quality: rows.length ? Math.round(rows.reduce((s, c) => s + consultQuality(c), 0) / rows.length) : null });
      }
      const flags = [];
      if (rate('explained_cost') !== null && rate('explained_cost') < 60) flags.push('Often does not explain the cost before treatment');
      if (rate('took_consent') !== null && rate('took_consent') < 80) flags.push('Consent not heard in every consultation');
      if (avgMin !== null && avgMin < TARGET_MIN) flags.push(`Short consultations (average ${avgMin.toFixed(1)} min)`);
      if (avg('interruptions') !== null && avg('interruptions') > 2) flags.push('Interrupts patients often');
      if (parts.reliability !== null && parts.reliability < 80) flags.push('Many no-shows or cancellations');

      return {
        id: d.id, name: d.name, specialization: d.specialization, score, parts,
        consults_analysed: audio.length, demo: audio.some((c) => c.source === 'demo'),
        avg_consult_min: avgMin === null ? null : round2(avgMin),
        doctor_talk_pct: avg('doctor_talk_pct') === null ? null : Math.round(avg('doctor_talk_pct')),
        clarity: avg('clarity') === null ? null : Math.round(avg('clarity')),
        empathy: avg('empathy') === null ? null : Math.round(avg('empathy')),
        checklist: { treatment: rate('explained_treatment'), aftercare: rate('explained_aftercare'), cost: rate('explained_cost'), consent: rate('took_consent') },
        questions_answered_pct: audio.reduce((s, c) => s + c.questions_asked, 0)
          ? Math.round((audio.reduce((s, c) => s + Math.min(c.questions_answered, c.questions_asked), 0) / audio.reduce((s, c) => s + c.questions_asked, 0)) * 100) : null,
        appointments: { completed, booked, no_show: n('no_show'), cancelled: n('cancelled') },
        converted: conv, revenue_inr: round2(revenue), tasks: { total: tasks.total, on_time: tasks.on_time || 0 },
        weeks, flags,
        recent: audio.slice(0, 8).map((c) => ({ date: c.date, minutes: round2(c.duration_sec / 60), quality: Math.round(consultQuality(c)), summary: c.summary, source: c.source })),
      };
    }),
  };
}

/**
 * Demo audio summaries for completed appointments of doctors whose room has a microphone. Each doctor gets a
 * different, consistent profile so the comparison is meaningful. Only adds rows for appointments that have none.
 */
export function fillDemoConsultAudio() {
  if (getSetting('tracking', {}).demo === false) return;
  const rows = db.prepare(`SELECT a.id, a.doctor_id, a.date, s.name AS service, c.id AS camera_id FROM appointments a
    JOIN cameras c ON c.doctor_id = a.doctor_id AND c.has_mic = 1 LEFT JOIN services s ON s.id = a.service_id
    WHERE a.status = 'completed' AND NOT EXISTS (SELECT 1 FROM consult_audio x WHERE x.appointment_id = a.id)`).all();
  const rnd = (seed) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const SUM = {
    good: ['Explained the treatment plan and number of sessions clearly; patient asked about side effects and got a full answer.',
      'Walked through aftercare and sun protection; confirmed cost and package options before booking.',
      'Checked previous treatment history, explained expected results honestly and took verbal consent.'],
    rushed: ['Consultation was short; treatment named but aftercare and cost not discussed.',
      'Patient asked two questions about downtime; only one was answered before the consultation ended.',
      'Explained the procedure briefly; consent not heard on the recording.'],
  };
  for (const r of rows) {
    const profile = r.doctor_id % 2 === 1 ? 'good' : 'rushed'; // demo: one thorough doctor, one rushed
    const s = r.id;
    const good = profile === 'good';
    const asked = Math.floor(rnd(s) * 4);
    saveConsultAudio({
      appointment_id: r.id, doctor_id: r.doctor_id, camera_id: null, date: r.date, source: 'demo',
      duration_sec: Math.round((good ? 11 + rnd(s + 1) * 8 : 5 + rnd(s + 1) * 6) * 60),
      doctor_talk_pct: Math.round(good ? 52 + rnd(s + 2) * 12 : 68 + rnd(s + 2) * 15),
      explained_treatment: rnd(s + 3) < (good ? 0.98 : 0.85), explained_aftercare: rnd(s + 4) < (good ? 0.92 : 0.5),
      explained_cost: rnd(s + 5) < (good ? 0.9 : 0.45), took_consent: rnd(s + 6) < (good ? 0.95 : 0.7),
      questions_asked: asked, questions_answered: good ? asked : Math.max(0, asked - (rnd(s + 7) < 0.5 ? 1 : 0)),
      clarity: Math.round(good ? 80 + rnd(s + 8) * 15 : 62 + rnd(s + 8) * 16), empathy: Math.round(good ? 78 + rnd(s + 9) * 18 : 58 + rnd(s + 9) * 18),
      interruptions: good ? Math.floor(rnd(s + 10) * 2) : 1 + Math.floor(rnd(s + 10) * 4),
      summary: `${r.service || 'Consultation'}: ${SUM[profile][s % 3]}`,
    });
  }
}
