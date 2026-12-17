import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** Everything the clinic saves (database + uploaded documents). On a server, set DATA_DIR to a folder outside the code. */
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'bonitaa.db');
export const db = new DatabaseSync(DB_PATH);

/** Built-in role keys (the full list, including roles the admin adds, is in the roles table). */
export const ROLES = ['owner', 'manager', 'admin', 'doctor', 'receptionist', 'pharmacist', 'sales', 'staff'];

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

  -- Roles: built-in ones are seeded; the admin can add more and change which modules each opens.
  CREATE TABLE IF NOT EXISTS roles (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    description TEXT,
    modules TEXT,                   -- JSON list of module keys; NULL = built-in default
    system INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 100,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Staff / employees -------------------------------------------------------
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    title TEXT,
    department TEXT,                -- management | sales | clinical | admin
    reports_to INTEGER REFERENCES users(id),
    specialization TEXT,
    phone TEXT,
    employee_code TEXT,
    joining_date TEXT,
    salary REAL NOT NULL DEFAULT 0,
    employment_status TEXT NOT NULL DEFAULT 'confirmed', -- onboarding | probation | confirmed | not_confirmed | exited
    probation_decision TEXT,
    probation_decision_at TEXT,
    probation_notes TEXT,
    agreement_signed_at TEXT,
    shift_start TEXT NOT NULL DEFAULT '10:00',
    shift_end TEXT NOT NULL DEFAULT '19:00',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Clinical ----------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    gender TEXT, dob TEXT,
    phone TEXT NOT NULL,
    email TEXT, address TEXT, blood_group TEXT, allergies TEXT, notes TEXT,
    source TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    price REAL NOT NULL DEFAULT 0,
    duration_min INTEGER NOT NULL DEFAULT 30,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doctor_id INTEGER REFERENCES users(id),
    service_id INTEGER REFERENCES services(id),
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled'
      CHECK (status IN ('scheduled','checked_in','completed','cancelled','no_show')),
    reason TEXT, diagnosis TEXT, prescription TEXT, notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS doctor_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL,          -- 0 = Sunday
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL
  );

  -- Inventory -----------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS medicines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'product',  -- product | consumable | medicine
    category TEXT,
    barcode TEXT UNIQUE,
    unit TEXT DEFAULT 'unit',
    stock INTEGER NOT NULL DEFAULT 0,
    reorder_level INTEGER NOT NULL DEFAULT 10,
    price REAL NOT NULL DEFAULT 0,
    expiry_date TEXT,
    supplier TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    qty INTEGER NOT NULL,                -- + in, - out
    type TEXT NOT NULL,                  -- in | out | sale | return | adjust
    ref TEXT,
    note TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Billing -------------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    patient_id INTEGER NOT NULL REFERENCES patients(id),
    appointment_id INTEGER REFERENCES appointments(id),
    date TEXT NOT NULL,
    subtotal REAL NOT NULL DEFAULT 0,
    discount REAL NOT NULL DEFAULT 0,
    tax_percent REAL NOT NULL DEFAULT 0,
    tax REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid','cancelled')),
    payment_method TEXT, notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('service','medicine','other')),
    item_id INTEGER,
    description TEXT NOT NULL,
    qty REAL NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    amount REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    method TEXT,
    date TEXT NOT NULL DEFAULT (date('now','localtime')),
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- CRM -------------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    channel TEXT NOT NULL DEFAULT 'digital',   -- digital | offline
    source TEXT NOT NULL,                      -- walk_in | instagram | facebook | google | website | referral | ivr_call | camp | hoarding
    interest TEXT,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','visited','converted','lost')),
    assigned_to INTEGER REFERENCES users(id),
    patient_id INTEGER REFERENCES patients(id),
    next_follow_up TEXT,
    follow_up_count INTEGER NOT NULL DEFAULT 0,
    lost_reason TEXT,
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS lead_activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    type TEXT NOT NULL,          -- note | call | whatsapp | status | visit
    body TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL DEFAULT 'inbound',
    from_number TEXT NOT NULL,
    to_number TEXT,
    ivr_option TEXT,
    status TEXT NOT NULL,            -- answered | missed | voicemail
    duration_sec INTEGER NOT NULL DEFAULT 0,
    agent_id INTEGER REFERENCES users(id),
    lead_id INTEGER REFERENCES leads(id),
    patient_id INTEGER REFERENCES patients(id),
    recording_url TEXT,
    provider_call_id TEXT,
    callback_done INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    started_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Tasks & time -------------------------------------------------------
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    assigned_to INTEGER REFERENCES users(id),
    created_by INTEGER REFERENCES users(id),
    patient_id INTEGER REFERENCES patients(id),
    due_date TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done')),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS time_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    patient_id INTEGER REFERENCES patients(id),
    started_at TEXT NOT NULL,
    ended_at TEXT,
    minutes INTEGER,
    note TEXT
  );

  -- HRMS -------------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    check_in TEXT,
    check_out TEXT,
    worked_minutes INTEGER,
    late_minutes INTEGER NOT NULL DEFAULT 0,
    ot_minutes INTEGER NOT NULL DEFAULT 0,
    ot_status TEXT,                 -- pending | approved | rejected
    source TEXT DEFAULT 'web',      -- web | cctv | manual
    UNIQUE (user_id, date)
  );

  CREATE TABLE IF NOT EXISTS leaves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,             -- casual | sick | lop
    from_date TEXT NOT NULL,
    to_date TEXT NOT NULL,
    days REAL NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    decided_by INTEGER REFERENCES users(id),
    decided_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS payroll (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    data TEXT NOT NULL,
    net_pay REAL NOT NULL,
    finalized_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (month, user_id)
  );

  CREATE TABLE IF NOT EXISTS employee_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doc_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | received | verified
    file_path TEXT,
    file_name TEXT,
    note TEXT,
    verified_by INTEGER REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (user_id, doc_type)
  );

  -- Monitoring ---------------------------------------------------------------
  CREATE TABLE IF NOT EXISTS cameras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location TEXT,
    doctor_id INTEGER REFERENCES users(id),
    stream_url TEXT,
    has_mic INTEGER NOT NULL DEFAULT 0,
    mic_enabled INTEGER NOT NULL DEFAULT 0,
    ai_enabled INTEGER NOT NULL DEFAULT 1,
    view_roles TEXT NOT NULL DEFAULT 'owner,manager',
    status TEXT NOT NULL DEFAULT 'online'
  );

  CREATE TABLE IF NOT EXISTS cctv_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    camera_id INTEGER REFERENCES cameras(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'low',   -- low | medium | high
    description TEXT NOT NULL,
    staff_id INTEGER REFERENCES users(id),
    confidence REAL,
    source TEXT NOT NULL DEFAULT 'ai',
    acknowledged_by INTEGER REFERENCES users(id),
    acknowledged_at TEXT,
    occurred_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS machines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT,
    room TEXT,
    default_minutes INTEGER NOT NULL DEFAULT 10,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS machine_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    patient_id INTEGER REFERENCES patients(id),
    operator_id INTEGER REFERENCES users(id),
    service_id INTEGER REFERENCES services(id),
    planned_minutes INTEGER,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    minutes REAL,
    notes TEXT
  );

  -- Alerts & SOPs -----------------------------------------------------------
  CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT,
    type TEXT NOT NULL,            -- cctv | low_stock | follow_up | machine_idle | missed_call | hr | system
    severity TEXT NOT NULL DEFAULT 'medium',
    title TEXT NOT NULL,
    message TEXT,
    link TEXT,
    read_at TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS sops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    title TEXT NOT NULL,
    department TEXT,
    description TEXT,
    frequency TEXT,                -- per_event | daily | weekly | once
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS sop_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sop_id INTEGER NOT NULL REFERENCES sops(id) ON DELETE CASCADE,
    step_no INTEGER NOT NULL,
    text TEXT NOT NULL,
    required INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS sop_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sop_id INTEGER NOT NULL REFERENCES sops(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id),
    ref TEXT,
    checked TEXT NOT NULL DEFAULT '[]',
    started_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    completed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments(date);
  CREATE INDEX IF NOT EXISTS idx_appt_doctor ON appointments(doctor_id);
  CREATE INDEX IF NOT EXISTS idx_inv_patient ON invoices(patient_id);
  CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
  CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone);
  CREATE INDEX IF NOT EXISTS idx_events_time ON cctv_events(occurred_at);
  CREATE INDEX IF NOT EXISTS idx_sessions_start ON machine_sessions(started_at);
  CREATE INDEX IF NOT EXISTS idx_alerts_open ON alerts(resolved_at);
`);

// Added later: per-user module access (JSON list of module keys; NULL = the role's default access).
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'access')) db.exec('ALTER TABLE users ADD COLUMN access TEXT');

// Added later: GPS position at check-in / check-out (geo_status: inside | outside | field | unknown).
{
  const have = db.prepare('PRAGMA table_info(attendance)').all().map((c) => c.name);
  for (const [col, type] of [['lat', 'REAL'], ['lng', 'REAL'], ['distance_m', 'INTEGER'], ['geo_status', 'TEXT'],
    ['out_lat', 'REAL'], ['out_lng', 'REAL'], ['out_distance_m', 'INTEGER'], ['out_geo_status', 'TEXT']]) {
    if (!have.includes(col)) db.exec(`ALTER TABLE attendance ADD COLUMN ${col} ${type}`);
  }
}

// Added later: GST (HSN/SAC + rate per item, CGST/SGST/IGST split per invoice) and barcode-scanned billing lines.
{
  const addCols = (table, cols) => {
    const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    for (const [col, type] of cols) if (!have.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addCols('services', [['sac', 'TEXT'], ['gst_rate', 'REAL'], ['price_note', 'TEXT']]);
  addCols('medicines', [['hsn', 'TEXT'], ['gst_rate', 'REAL']]);
  addCols('invoices', [['payment_type', "TEXT NOT NULL DEFAULT 'full'"], ['cgst', 'REAL NOT NULL DEFAULT 0'], ['sgst', 'REAL NOT NULL DEFAULT 0'],
    ['igst', 'REAL NOT NULL DEFAULT 0'], ['interstate', 'INTEGER NOT NULL DEFAULT 0'], ['patient_gstin', 'TEXT'], ['place_of_supply', 'TEXT']]);
  addCols('invoice_items', [['hsn_sac', 'TEXT'], ['gst_rate', 'REAL NOT NULL DEFAULT 0'], ['taxable', 'REAL'], ['gst_amount', 'REAL NOT NULL DEFAULT 0'],
    ['barcode', 'TEXT'], ['scan_source', 'TEXT']]);

  // Product-only sales: a buyer who only purchases products is a 'customer', not a patient, and the bill is a 'product' sale,
  // so it is not counted as a consultation or a new patient.
  const hadSaleType = db.prepare('PRAGMA table_info(invoices)').all().some((c) => c.name === 'sale_type');
  addCols('patients', [['kind', "TEXT NOT NULL DEFAULT 'patient'"]]);
  addCols('invoices', [['sale_type', "TEXT NOT NULL DEFAULT 'treatment'"]]);
  if (!hadSaleType) {
    db.exec(`UPDATE invoices SET sale_type = 'product' WHERE appointment_id IS NULL
               AND NOT EXISTS (SELECT 1 FROM invoice_items ii WHERE ii.invoice_id = invoices.id AND ii.item_type = 'service')`);
  }
}

// Added later: live CCTV through go2rtc. channel = DVR channel number, stream_name = the go2rtc stream (cam1, cam2 …).
{
  const have = db.prepare('PRAGMA table_info(cameras)').all().map((c) => c.name);
  if (!have.includes('channel')) db.exec('ALTER TABLE cameras ADD COLUMN channel INTEGER');
  if (!have.includes('stream_name')) db.exec('ALTER TABLE cameras ADD COLUMN stream_name TEXT');
}

// Added later: staff and logins are separate. Only a few people sign in to the ERP; everyone else is staff without a login.
// "Disable" used to switch off the login but also hid the person everywhere, so those people come back as staff with no login.
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'can_login')) {
  db.exec(`ALTER TABLE users ADD COLUMN can_login INTEGER NOT NULL DEFAULT 1;
           UPDATE users SET can_login = 0 WHERE active = 0;
           UPDATE users SET active = 1 WHERE active = 0 AND employment_status NOT IN ('exited','not_confirmed');`);
}

// Added later: who consulted the patient and who closed the deal on each bill (for staff incentives).
{
  const have = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name);
  if (!have.includes('closed_by')) db.exec('ALTER TABLE invoices ADD COLUMN closed_by INTEGER REFERENCES users(id)');
  if (!have.includes('consulted_by')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN consulted_by INTEGER REFERENCES users(id);
             UPDATE invoices SET consulted_by = (SELECT doctor_id FROM appointments a WHERE a.id = invoices.appointment_id) WHERE appointment_id IS NOT NULL;`);
  }
}

// Added later: air conditioners are tracked next to the machines (kind = 'ac'): on / off only, no patient.
if (!db.prepare('PRAGMA table_info(machines)').all().some((c) => c.name === 'kind')) db.exec("ALTER TABLE machines ADD COLUMN kind TEXT NOT NULL DEFAULT 'machine'");

// Added later: clinic spending, to compare against collections ("how we spend").
// with_bill = 1 when the vendor gave a bill / GST invoice, 0 for spends paid without one.
db.exec(`
  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    vendor TEXT,
    amount REAL NOT NULL,
    gst_amount REAL NOT NULL DEFAULT 0,
    with_bill INTEGER NOT NULL DEFAULT 1,
    bill_no TEXT,
    payment_method TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
`);
/** Default HSN/SAC codes and GST rates for items that have none (editable per item; confirm final rates with the clinic's CA). */
export function backfillGst() {
  db.exec(`UPDATE services SET sac = CASE WHEN category = 'Consultation' THEN '999312' ELSE '999722' END WHERE sac IS NULL;
           UPDATE services SET gst_rate = CASE WHEN category = 'Consultation' THEN 0 ELSE 18 END WHERE gst_rate IS NULL;
           UPDATE medicines SET hsn = CASE kind WHEN 'medicine' THEN '3004' WHEN 'product' THEN '3304' ELSE '3005' END WHERE hsn IS NULL;
           UPDATE medicines SET gst_rate = CASE kind WHEN 'medicine' THEN 5 ELSE 18 END WHERE gst_rate IS NULL;`);
}

/** Run fn inside a transaction; rolls back on error. Nested calls join the outer transaction. */
let depth = 0;
export function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN');
  depth++;
  try {
    const result = fn();
    depth--;
    db.exec('COMMIT');
    return result;
  } catch (err) {
    depth--;
    db.exec('ROLLBACK');
    throw err;
  }
}

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
/** Local "YYYY-MM-DD HH:MM:SS". */
export const nowLocal = (d = new Date()) => `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export function shiftDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return ymd(d);
}

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

/** Create an alert unless an unresolved one with the same key exists. */
export function raiseAlert({ key = null, type, severity = 'medium', title, message = null, link = null }) {
  if (key && db.prepare('SELECT id FROM alerts WHERE key = ? AND resolved_at IS NULL').get(key)) return null;
  return db.prepare('INSERT INTO alerts (key, type, severity, title, message, link) VALUES (?, ?, ?, ?, ?, ?)')
    .run(key, type, severity, title, message, link).lastInsertRowid;
}

export function logStock(medicineId, qty, type, userId, ref = null, note = null) {
  db.prepare('INSERT INTO stock_movements (medicine_id, qty, type, ref, note, user_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(medicineId, qty, type, ref, note, userId ?? null);
}
