import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, backfillGst, DATA_DIR } from './db.js';
import { requireAuth } from './auth.js';
import { seedIfEmpty, seedSampleExpenses } from './seed.js';
import { fillDemoGeo } from './geo.js';
import { fillDemoPings, sweepTracking } from './tracking.js';
import { fillDemoConsultAudio } from './doctorPerformance.js';

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import patientRoutes from './routes/patients.js';
import serviceRoutes from './routes/services.js';
import appointmentRoutes from './routes/appointments.js';
import medicineRoutes from './routes/medicines.js';
import invoiceRoutes from './routes/invoices.js';
import dashboardRoutes from './routes/dashboard.js';
import leadRoutes from './routes/leads.js';
import callRoutes, { ivrWebhook } from './routes/calls.js';
import taskRoutes from './routes/tasks.js';
import hrRoutes from './routes/hr.js';
import monitoringRoutes, { cctvWebhook, simulateEvent } from './routes/monitoring.js';
import machineRoutes from './routes/machines.js';
import doctorRoutes, { consultAudioWebhook } from './routes/doctors.js';
import alertRoutes, { runAlertChecks } from './routes/alerts.js';
import sopRoutes, { sopWebhook } from './routes/sops.js';
import settingsRoutes from './routes/settings.js';
import reportRoutes from './routes/reports.js';
import assistantRoutes from './routes/assistant.js';
import roleRoutes from './routes/roles.js';
import expenseRoutes from './routes/expenses.js';
import { featureGate, seedRoles } from './modules.js';
import { loadClinicServices } from './catalogue.js';

seedRoles();
seedIfEmpty();
loadClinicServices();
seedSampleExpenses();
fillDemoGeo();
fillDemoPings();
fillDemoConsultAudio();
backfillGst();

const app = express();
app.use(cors());
app.use(express.json({ limit: '8mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);

// Machine-to-machine webhooks (header x-api-key = integration key from Settings).
app.use('/api/integrations/cctv/events', cctvWebhook);
app.use('/api/integrations/cctv/consult-audio', consultAudioWebhook);
app.use('/api/integrations/ivr/calls', featureGate('crm'), ivrWebhook);
app.use('/api/integrations/sops', sopWebhook);

const routes = {
  users: userRoutes, patients: patientRoutes, services: serviceRoutes, appointments: appointmentRoutes,
  medicines: medicineRoutes, invoices: invoiceRoutes, dashboard: dashboardRoutes, leads: leadRoutes,
  calls: callRoutes, tasks: taskRoutes, hr: hrRoutes, monitoring: monitoringRoutes, machines: machineRoutes,
  doctors: doctorRoutes, alerts: alertRoutes, sops: sopRoutes, settings: settingsRoutes,
  assistant: assistantRoutes, reports: reportRoutes, roles: roleRoutes, expenses: expenseRoutes,
};
// The CRM area (walk-ins, leads, calls) answers only when it is switched on in Settings.
const GATED = { leads: featureGate('crm'), calls: featureGate('crm') };
for (const [name, router] of Object.entries(routes)) app.use(`/api/${name}`, requireAuth, ...(GATED[name] ? [GATED[name]] : []), router);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Android app download: copy the APK to DATA_DIR/downloads/bonitaa-erp.apk and share https://<domain>/download/bonitaa-erp.apk
const downloads = path.join(DATA_DIR, 'downloads');
fs.mkdirSync(downloads, { recursive: true });
app.use('/download', express.static(downloads, {
  fallthrough: false,
  setHeaders: (res, file) => { if (file.endsWith('.apk')) res.setHeader('Content-Type', 'application/vnd.android.package-archive'); },
}));

// Serve the built React app in production.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status === 500) console.error(err);
  let message = err.message || 'Server error';
  if (/UNIQUE constraint/.test(message)) message = 'A record with this value already exists';
  if (/FOREIGN KEY constraint/.test(message)) message = 'This record is linked to other data and cannot be changed';
  res.status(status).json({ error: message });
});

// Background jobs: owner alert checks, and the demo CCTV AI simulator (turn off in CCTV page or Settings).
const safe = (fn) => () => { try { fn(); } catch (e) { console.error('[job]', e.message); } };
setTimeout(safe(runAlertChecks), 3000);
setInterval(safe(runAlertChecks), 3 * 60 * 1000);
setInterval(safe(() => { fillDemoPings(); sweepTracking(); }), 60 * 1000);
setInterval(safe(() => { if (Math.random() < 0.5) simulateEvent(); }), 90 * 1000);

const PORT = Number(process.env.PORT) || 4600;
app.listen(PORT, () => {
  console.log(`Bonitaa ERP API running on http://localhost:${PORT}`);
});

process.on('SIGINT', () => { db.close(); process.exit(0); });
