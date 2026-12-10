import { Router } from 'express';
import { allow } from '../auth.js';
import { h, HttpError } from '../util.js';
import { importHistory, revenueProjection, saveProjectionConfig } from '../projections.js';
import { doctorPerformance } from '../doctorPerformance.js';

const r = Router();

// Revenue projections by quarter and financial year. ?adjust=10 applies a +10% what-if growth to projected figures.
r.get('/projections', allow('manager'), h((req, res) => {
  const adjust = Number(req.query.adjust || 0);
  if (!Number.isFinite(adjust) || adjust < -50 || adjust > 100) throw new HttpError(400, 'Adjustment must be between -50% and +100%');
  res.json(revenueProjection({ adjustPct: adjust }));
}));

// Doctor performance: consultation audio (CCTV microphone) + appointments, conversion, tasks. Owner and managers.
r.get('/doctor-performance', allow('manager'), (req, res) => res.json(doctorPerformance({ from: req.query.from, to: req.query.to })));

r.put('/projection-settings', allow(), h((req, res) => res.json(saveProjectionConfig(req.body))));

// Past monthly sales from the old billing software, e.g. { "months": { "2025-04": 125000 } }.
r.put('/history', allow(), h((req, res) => res.json(importHistory(req.body.months))));

export default r;
