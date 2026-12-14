import { Router } from 'express';
import crypto from 'node:crypto';
import { getSetting, setSetting } from '../db.js';
import { allow } from '../auth.js';
import { h } from '../util.js';
import { assistantStatus } from './assistant.js';
import { billingConfig, saveBillingConfig, checkGstin } from '../billing.js';
import { projectionConfig } from '../projections.js';
import { FEATURES, features } from '../modules.js';

export const DEFAULT_CLINIC = {
  name: 'Bonitaa Skin & Hair Clinic',
  branch: 'Gandhipuram, Coimbatore',
  address: 'No. 249, 250, 9th Street Extn, Gandhipuram, Coimbatore - 641012',
  phone: '+91 96914 55666',
  email: 'customercare@bonitaa.co.in',
  gstin: '',
  hours: '9:45 AM – 8:00 PM',
  open_time: '09:45',
  close_time: '20:00',
};
export const clinic = () => ({ ...DEFAULT_CLINIC, ...getSetting('clinic', {}) });

const r = Router();

// Clinic details are needed by everyone (invoice header).
r.get('/clinic', (req, res) => res.json(clinic()));

r.get('/', allow(), (req, res) => {
  res.json({
    clinic: clinic(),
    integration_key: getSetting('integration_key'),
    assistant: assistantStatus(),
    billing: billingConfig(),
    projection: projectionConfig(),
    features: features(),
  });
});

/** Switch whole areas on or off, e.g. { crm: false }. */
r.put('/features', allow(), (req, res) => {
  const next = { ...features() };
  for (const k of Object.keys(FEATURES)) if (k in (req.body || {})) next[k] = !!req.body[k];
  setSetting('features', next);
  res.json(next);
});

r.put('/clinic', allow(), h((req, res) => {
  const body = { ...req.body };
  if ('gstin' in body) body.gstin = checkGstin(body.gstin);
  setSetting('clinic', { ...clinic(), ...body });
  res.json(clinic());
}));

r.put('/billing', allow(), h((req, res) => res.json(saveBillingConfig(req.body))));

r.post('/integration-key/rotate', allow(), h((req, res) => {
  const key = crypto.randomBytes(24).toString('hex');
  setSetting('integration_key', key);
  res.json({ integration_key: key });
}));

export default r;
