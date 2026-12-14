import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, tx, today, shiftDays, nowLocal, setSetting, getSetting, logStock } from './db.js';
import { ensureDocChecklist, DOC_TYPES } from './routes/hr.js';
import { upsertSop } from './routes/sops.js';
import { SOURCES } from './routes/leads.js';
import { CLINIC_SERVICES } from './catalogue.js';

// Deterministic random so every fresh demo database looks the same.
let seed = 20261208;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const isSunday = (d) => new Date(d + 'T00:00:00').getDay() === 0;
const at = (date, hhmm) => `${date} ${hhmm}:00`;
const hm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

export function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;
  const t = today();
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

  tx(() => {
    setSetting('integration_key', crypto.randomBytes(24).toString('hex'));
    setSetting('cctv_simulator', true);

    // ---------------------------------------------------------- Staff & org chart
    const hash = (p) => bcrypt.hashSync(p, 10);
    const addUser = db.prepare(`INSERT INTO users (name, email, password_hash, role, title, department, reports_to, specialization, phone,
      employee_code, joining_date, salary, employment_status, agreement_signed_at, shift_start, shift_end)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    let n = 0;
    const user = (name, email, pw, role, title, dept, reportsTo, salary, opts = {}) => {
      n++;
      const joined = opts.joined || shiftDays(t, -400 - n * 20);
      return Number(addUser.run(name, email, hash(pw), role, title, dept, reportsTo, opts.spec || null, `90000000${String(n).padStart(2, '0')}`,
        `BON${String(n).padStart(3, '0')}`, joined, salary, opts.status || 'confirmed', opts.status === 'onboarding' ? null : joined,
        opts.shift || '10:00', opts.shiftEnd || '19:00').lastInsertRowid);
    };
    const owner = user('Admin', 'bonitaacrm@123', 'test@321', 'owner', 'Owner / Managing Director', 'management', null, 0);
    const manager = user('Anitha Mohan', 'manager@bonitaa.com', 'manager123', 'manager', 'Clinic Manager', 'management', owner, 45000);
    const adminHead = user('Suresh Babu', 'admin@bonitaa.com', 'admin123', 'admin', 'Admin & Finance Head', 'admin', manager, 38000);
    const salesHead = user('Vignesh Ramesh', 'sales@bonitaa.com', 'sales123', 'sales', 'Sales Head', 'sales', manager, 35000);
    const drPriya = user('Dr. Priya Raman', 'priya@bonitaa.com', 'doctor123', 'doctor', 'Doctor Head – Dermatologist', 'clinical', manager, 90000, { spec: 'Dermatology', shift: '10:30' });
    const drArun = user('Dr. Arun Kumar', 'arun@bonitaa.com', 'doctor123', 'doctor', 'Trichologist', 'clinical', drPriya, 75000, { spec: 'Trichology', shift: '11:00', shiftEnd: '20:00' });
    const therapist = user('Deepa Lakshmi', 'therapist@bonitaa.com', 'staff123', 'staff', 'Laser Therapist', 'clinical', drPriya, 22000);
    const telecaller = user('Priya Dharshini', 'telecaller@bonitaa.com', 'sales123', 'sales', 'Tele-caller (Digital leads)', 'sales', salesHead, 16000);
    const fieldExec = user('Karthik Raja', 'field@bonitaa.com', 'sales123', 'sales', 'Field Marketing Executive (Offline)', 'sales', salesHead, 18000);
    const reception = user('Kavya S', 'reception@bonitaa.com', 'reception123', 'receptionist', 'Front Desk Executive', 'admin', adminHead, 17000, { shift: '09:30', shiftEnd: '18:30' });
    const pharmacist = user('Manoj Kumar', 'pharmacy@bonitaa.com', 'pharmacy123', 'pharmacist', 'Pharmacist & Stock Keeper', 'admin', adminHead, 20000);
    const accounts = user('Lavanya M', 'accounts@bonitaa.com', 'staff123', 'staff', 'Accounts Executive', 'admin', adminHead, 21000);
    const probationer = user('Sneha R', 'sneha@bonitaa.com', 'staff123', 'receptionist', 'Front Desk Executive (Trainee)', 'admin', adminHead, 14000,
      { joined: shiftDays(t, -84), status: 'probation', shift: '09:30', shiftEnd: '18:30' });
    const newHire = user('Gokul Nathan', 'gokul@bonitaa.com', 'staff123', 'staff', 'Therapy Assistant', 'clinical', drPriya, 15000,
      { joined: shiftDays(t, 3), status: 'onboarding' });
    const staffAll = [manager, adminHead, salesHead, drPriya, drArun, therapist, telecaller, fieldExec, reception, pharmacist, accounts, probationer];

    // Hiring documents: everyone verified except the new hire.
    for (const id of [...staffAll, newHire]) {
      ensureDocChecklist(id);
      if (id !== newHire) db.prepare(`UPDATE employee_documents SET status = 'verified', verified_by = ? WHERE user_id = ? AND doc_type != 'pg'`).run(adminHead, id);
    }
    for (const [type, status] of [['aadhaar', 'verified'], ['pan', 'verified'], ['sslc_10', 'received'], ['hsc_12', 'received'], ['bank_statements', 'received']]) {
      db.prepare('UPDATE employee_documents SET status = ? WHERE user_id = ? AND doc_type = ?').run(status, newHire, type);
    }

    // Doctor schedules (Mon–Sat).
    const sched = db.prepare('INSERT INTO doctor_schedules (doctor_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)');
    for (let wd = 1; wd <= 6; wd++) {
      sched.run(drPriya, wd, '10:30', '14:00');
      sched.run(drPriya, wd, '15:00', '18:30');
      if (wd !== 3) sched.run(drArun, wd, '11:00', '19:00');
    }

    // ---------------------------------------------------------- Services (the clinic's real list and prices, see catalogue.js)
    const addSvc = db.prepare('INSERT INTO services (name, category, price, duration_min, price_note) VALUES (?, ?, ?, ?, ?)');
    const svc = {};
    for (const [name, cat, price, mins, note] of CLINIC_SERVICES) svc[name] = Number(addSvc.run(name, cat, price, mins, note).lastInsertRowid);

    // ---------------------------------------------------------- Inventory with barcodes
    const addMed = db.prepare(`INSERT INTO medicines (name, kind, category, barcode, unit, stock, reorder_level, price, expiry_date, supplier)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const med = {};
    for (const [name, kind, cat, code, unit, stock, reorder, price, exp, sup] of [
      ['Bonitaa Hair Serum 60ml', 'product', 'Hair Care', '8901234500017', 'bottle', 34, 10, 1250, shiftDays(t, 420), 'Bonitaa Labs'],
      ['Minoxidil 5% Solution', 'medicine', 'Hair Care', '8901234500024', 'bottle', 6, 10, 780, shiftDays(t, 250), 'MedPlus Wholesale'],
      ['Biotin 10mg Tablets', 'medicine', 'Supplement', '8901234500031', 'strip', 4, 12, 280, shiftDays(t, 365), 'Apollo Pharma Supply'],
      ['Sunscreen SPF 50 (50g)', 'product', 'Skin Care', '8901234500048', 'tube', 42, 10, 650, shiftDays(t, 400), 'DermaCare Distributors'],
      ['Ketoconazole Shampoo 100ml', 'medicine', 'Hair Care', '8901234500055', 'bottle', 25, 8, 420, shiftDays(t, 38), 'MedPlus Wholesale'],
      ['Vitamin C Face Serum 30ml', 'product', 'Skin Care', '8901234500062', 'bottle', 18, 6, 990, shiftDays(t, 300), 'Bonitaa Labs'],
      ['Adapalene Gel 0.1%', 'medicine', 'Topical', '8901234500079', 'tube', 22, 8, 320, shiftDays(t, 280), 'MedPlus Wholesale'],
      ['PRP Kit (single use)', 'consumable', 'Procedure', 'BN-PRP-0001', 'kit', 15, 10, 1800, shiftDays(t, 200), 'RegenLab India'],
      ['HydraFacial Tip Set', 'consumable', 'Procedure', 'BN-HYD-0002', 'set', 9, 5, 900, null, 'HydraFacial India'],
      ['Numbing Cream 30g', 'consumable', 'Procedure', 'BN-NUM-0003', 'tube', 7, 6, 450, shiftDays(t, 52), 'DermaCare Distributors'],
      ['Sterile Gloves (box of 100)', 'consumable', 'Hygiene', 'BN-GLV-0004', 'box', 12, 4, 600, shiftDays(t, 700), 'Medline'],
      ['Laser Gel 5L', 'consumable', 'Procedure', 'BN-LSG-0005', 'can', 2, 2, 1500, shiftDays(t, 500), 'Lumenis Supplies'],
    ]) {
      const id = Number(addMed.run(name, kind, cat, code, unit, stock, reorder, price, exp, sup).lastInsertRowid);
      med[name] = id;
      logStock(id, stock, 'in', pharmacist, 'Opening stock');
    }

    // ---------------------------------------------------------- Patients
    const addPt = db.prepare('INSERT INTO patients (name, gender, dob, phone, email, address, blood_group, allergies, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const patients = [];
    for (const [name, g, dob, phone, area, bg, allergy, source] of [
      ['Lakshmi Narayanan', 'Female', '1992-04-12', '9840011111', 'RS Puram', 'B+', null, 'walk_in'],
      ['Rahul Menon', 'Male', '1988-11-03', '9840022222', 'Peelamedu', 'O+', 'Penicillin', 'instagram'],
      ['Divya Krishnan', 'Female', '1999-07-21', '9840033333', 'Saibaba Colony', 'A+', null, 'walk_in'],
      ['Karthik Subramanian', 'Male', '1985-01-30', '9840044444', 'Gandhipuram', 'AB+', null, 'google'],
      ['Meena Rajesh', 'Female', '1995-09-09', '9840055555', 'Singanallur', 'O-', 'Sulfa drugs', 'referral'],
      ['Arvind Swamy', 'Male', '1990-02-14', '9840066666', 'Ramanathapuram', 'B-', null, 'facebook'],
      ['Nithya Sekar', 'Female', '1997-12-01', '9840077777', 'Ganapathy', 'A-', null, 'walk_in'],
      ['Prakash Murugan', 'Male', '1983-06-18', '9840088888', 'Vadavalli', 'O+', null, 'ivr_call'],
      ['Shalini Venkat', 'Female', '2000-03-25', '9840099999', 'Race Course', 'B+', null, 'website'],
      ['Mohammed Irfan', 'Male', '1993-08-08', '9841011111', 'Ukkadam', 'A+', null, 'walk_in'],
      ['Janani Prabhu', 'Female', '1996-10-30', '9841022222', 'Kuniyamuthur', 'O+', 'Latex', 'instagram'],
      ['Senthil Kumar', 'Male', '1979-05-05', '9841033333', 'Thudiyalur', 'AB-', null, 'camp'],
    ]) {
      const id = Number(addPt.run(name, g, dob, phone, `${name.split(' ')[0].toLowerCase()}@example.com`, `${area}, Coimbatore`, bg, allergy, source,
        `${shiftDays(t, -int(5, 40))} 11:00:00`).lastInsertRowid);
      db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BP${String(id).padStart(5, '0')}`, id);
      patients.push(id);
    }

    // ---------------------------------------------------------- Appointments & invoices (last 14 days, today, upcoming)
    const addAppt = db.prepare(`INSERT INTO appointments (patient_id, doctor_id, service_id, date, time, status, reason, diagnosis, prescription, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const hairSvcs = ['Hair & Scalp Consultation', 'Bio Pro PRP', 'GFC (Hair)', 'Excel GFC', 'PRP (Hair)', 'ADT'];
    const skinSvcs = ['Dermatology Consultation', 'Hydrafacial', 'Q-Switch Laser', 'MNRF (Microneedling)', 'Laser Hair Reduction', 'Chemical Peel'];
    const dx = {
      hair: [['Androgenetic alopecia, early', 'Minoxidil 5% twice daily; Biotin 10mg daily; PRP every 4 weeks'], ['Telogen effluvium', 'Biotin 10mg daily; Ketoconazole shampoo twice weekly']],
      skin: [['Post-acne scarring', 'Adapalene gel at night; Sunscreen SPF 50; MNRF in 4 weeks'], ['Melasma', 'Sunscreen SPF 50 every 3 hours; Vitamin C serum; Q-Switch session']],
    };
    const addInv = db.prepare(`INSERT INTO invoices (patient_id, appointment_id, date, subtotal, discount, tax_percent, tax, total, paid, status, payment_method, created_by)
      VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?)`);
    const addItem = db.prepare('INSERT INTO invoice_items (invoice_id, item_type, item_id, description, qty, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const addPay = db.prepare('INSERT INTO payments (invoice_id, amount, method, date, created_by) VALUES (?, ?, ?, ?, ?)');
    const priceOf = (s) => db.prepare('SELECT price FROM services WHERE id = ?').get(svc[s]).price;
    const medPrice = (m) => db.prepare('SELECT price FROM medicines WHERE id = ?').get(med[m]).price;
    for (let d = -14; d <= 3; d++) {
      const date = shiftDays(t, d);
      if (isSunday(date)) continue;
      const count = d === 0 ? 6 : d > 0 ? 3 : int(3, 6);
      for (let i = 0; i < count; i++) {
        const hair = rand() < 0.5;
        const doctor = hair ? drArun : drPriya;
        const s = pick(hair ? hairSvcs : skinSvcs);
        const timeMin = 11 * 60 + i * 50 + (hair ? 0 : -20);
        const time = hm(timeMin);
        let status = d < 0 ? (rand() < 0.88 ? 'completed' : pick(['no_show', 'cancelled'])) : d > 0 ? 'scheduled'
          : timeMin + 40 < nowMin ? 'completed' : timeMin < nowMin + 30 ? 'checked_in' : 'scheduled';
        const [diag, rx] = status === 'completed' ? pick(dx[hair ? 'hair' : 'skin']) : [null, null];
        const pid = pick(patients);
        const apptId = Number(addAppt.run(pid, doctor, svc[s], date, time, status, hair ? 'Hair fall / thinning' : 'Skin concern', diag, rx, reception).lastInsertRowid);
        if (status === 'completed') {
          const lines = [['service', svc[s], s, 1, priceOf(s)]];
          if (rand() < 0.6) { const m = pick(hair ? ['Bonitaa Hair Serum 60ml', 'Minoxidil 5% Solution', 'Ketoconazole Shampoo 100ml'] : ['Sunscreen SPF 50 (50g)', 'Vitamin C Face Serum 30ml', 'Adapalene Gel 0.1%']); lines.push(['medicine', med[m], m, 1, medPrice(m)]); }
          const total = lines.reduce((sum, l) => sum + l[3] * l[4], 0);
          const paid = rand() < 0.85 ? total : Math.round(total / 2);
          const method = pick(['upi', 'upi', 'card', 'cash']);
          const inv = Number(addInv.run(pid, apptId, date, total, total, paid, paid >= total ? 'paid' : 'partial', method, reception).lastInsertRowid);
          db.prepare('UPDATE invoices SET number = ? WHERE id = ?').run(`INV-${String(inv).padStart(5, '0')}`, inv);
          for (const l of lines) addItem.run(inv, ...l, l[3] * l[4]);
          if (paid) addPay.run(inv, paid, method, date, reception);
        }
      }
    }

    // ---------------------------------------------------------- CRM leads (walk-ins convert best)
    const firstNames = ['Saranya', 'Mohan', 'Keerthana', 'Arjun', 'Nandhini', 'Bala', 'Revathi', 'Sathish', 'Gayathri', 'Hari', 'Kavitha', 'Dinesh',
      'Pooja', 'Ashwin', 'Swetha', 'Vijay', 'Abinaya', 'Ramesh', 'Harini', 'Naveen', 'Sangeetha', 'Gowtham', 'Yamini', 'Ajith', 'Ramya', 'Surya',
      'Madhu', 'Sandhya', 'Kishore', 'Bhavani', 'Pradeep', 'Indhu'];
    const lastInitials = ['K', 'R', 'S', 'M', 'P', 'V', 'N', 'T'];
    const interests = ['Hair fall treatment', 'PRP for hair', 'Hair transplant enquiry', 'HydraFacial', 'Laser hair removal', 'Acne scars', 'Pigmentation', 'Dandruff', 'Botox'];
    const convRate = { walk_in: 0.6, referral: 0.45, ivr_call: 0.3, instagram: 0.18, facebook: 0.15, google: 0.25, website: 0.2, camp: 0.2, hoarding: 0.12 };
    const addLead = db.prepare(`INSERT INTO leads (name, phone, email, channel, source, interest, status, assigned_to, next_follow_up, follow_up_count, lost_reason, notes, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addAct = db.prepare('INSERT INTO lead_activities (lead_id, type, body, user_id, created_at) VALUES (?, ?, ?, ?, ?)');
    const sourcesWeighted = ['walk_in', 'walk_in', 'walk_in', 'instagram', 'instagram', 'facebook', 'google', 'google', 'website', 'referral', 'ivr_call', 'camp', 'hoarding'];
    firstNames.forEach((fn, i) => {
      const source = sourcesWeighted[i % sourcesWeighted.length];
      const ageDays = int(0, 30);
      const created = `${shiftDays(t, -ageDays)} ${hm(int(10 * 60, 18 * 60))}:00`;
      const owner_ = source === 'walk_in' ? reception : ['camp', 'hoarding'].includes(source) ? fieldExec : telecaller;
      let status = 'new';
      const r = rand();
      if (ageDays > 2) status = r < convRate[source] ? 'converted' : r < convRate[source] + 0.15 ? 'lost' : pick(['contacted', 'visited', 'contacted']);
      else if (source === 'walk_in') status = 'visited';
      else if (ageDays > 0) status = 'contacted';
      const open = ['new', 'contacted', 'visited'].includes(status);
      const nextFu = open ? shiftDays(t, i % 4 === 0 ? -int(1, 3) : int(0, 3)) : null;
      const leadId = Number(addLead.run(`${fn} ${pick(lastInitials)}`, `9${String(700000000 + i * 1234567).slice(0, 9)}`, null, SOURCES[source], source,
        pick(interests), status, owner_, nextFu, open ? int(0, 2) : int(1, 4), status === 'lost' ? pick(['Price too high', 'Went to another clinic', 'Not reachable', 'Not interested now']) : null,
        null, owner_, created, created).lastInsertRowid);
      addAct.run(leadId, 'status', `Lead created from ${source.replace('_', ' ')}`, owner_, created);
      if (status !== 'new') addAct.run(leadId, 'call', 'Called – explained treatment options and pricing', owner_, created);
      if (status === 'converted') {
        const p = Number(addPt.run(`${fn} ${pick(lastInitials)}`, pick(['Female', 'Male']), null, `9${String(700000000 + i * 1234567).slice(0, 9)}`, null, 'Coimbatore', null, null, source, created).lastInsertRowid);
        db.prepare('UPDATE patients SET code = ? WHERE id = ?').run(`BP${String(p).padStart(5, '0')}`, p);
        db.prepare('UPDATE leads SET patient_id = ? WHERE id = ?').run(p, leadId);
        addAct.run(leadId, 'status', 'Converted to patient', owner_, created);
      }
    });

    // ---------------------------------------------------------- IVR calls (last 7 days)
    const addCall = db.prepare(`INSERT INTO calls (from_number, ivr_option, status, duration_sec, agent_id, lead_id, patient_id, callback_done, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const menu = ['1 · Book a new consultation', '2 · Existing patient – appointment or follow-up', '3 · Hair treatment enquiry', '4 · Skin treatment enquiry', '0 · Talk to the front desk'];
    const leadsForCalls = db.prepare('SELECT id, phone FROM leads ORDER BY RANDOM() LIMIT 14').all();
    for (let i = 0; i < 22; i++) {
      const d = shiftDays(t, -int(0, 6));
      const answered = rand() < 0.72;
      const l = i < leadsForCalls.length ? leadsForCalls[i] : null;
      const pt = !l ? db.prepare('SELECT id, phone FROM patients ORDER BY RANDOM() LIMIT 1').get() : null;
      addCall.run(l?.phone || pt.phone, pick(menu), answered ? 'answered' : 'missed', answered ? int(40, 360) : 0, answered ? pick([reception, telecaller]) : null,
        l?.id ?? null, pt?.id ?? null, answered || d < t ? 1 : 0, at(d, hm(int(10 * 60, 18 * 60))));
    }

    // ---------------------------------------------------------- Attendance, leave, OT (last 25 days)
    const addAtt = db.prepare(`INSERT INTO attendance (user_id, date, check_in, check_out, worked_minutes, late_minutes, ot_minutes, ot_status, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addLeave = db.prepare(`INSERT INTO leaves (user_id, type, from_date, to_date, days, reason, status, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const leaveDay = shiftDays(t, -6) ; const sickDay = isSunday(leaveDay) ? shiftDays(leaveDay, 1) : leaveDay;
    addLeave.run(therapist, 'sick', sickDay, sickDay, 1, 'Fever', 'approved', manager, at(sickDay, '09:00'));
    const lopDay = isSunday(shiftDays(t, -11)) ? shiftDays(t, -10) : shiftDays(t, -11);
    addLeave.run(probationer, 'lop', lopDay, lopDay, 1, 'Family function', 'approved', manager, at(lopDay, '09:00'));
    addLeave.run(telecaller, 'casual', shiftDays(t, 5), shiftDays(t, 6), 2, 'Sister’s wedding', 'pending', null, null);
    const unapprovedAbsence = { [fieldExec]: shiftDays(t, -4) };
    const users = db.prepare('SELECT * FROM users WHERE id IN (' + staffAll.join(',') + ')').all();
    for (let d = -25; d <= 0; d++) {
      const date = shiftDays(t, d);
      if (isSunday(date)) continue;
      for (const u of users) {
        if (u.joining_date > date) continue;
        if ((u.id === therapist && date === sickDay) || (u.id === probationer && date === lopDay) || unapprovedAbsence[u.id] === date) continue;
        const start = Number(u.shift_start.slice(0, 2)) * 60 + Number(u.shift_start.slice(3));
        const lateBy = rand() < 0.12 ? int(12, 40) : int(-10, 8);
        const inMin = start + lateBy;
        if (d === 0 && inMin > nowMin) continue; // not in yet today
        const late = Math.max(0, lateBy - 10);
        const otExtra = rand() < 0.1 ? int(45, 120) : int(-15, 15);
        const outMin = inMin + 9 * 60 + otExtra;
        const checkedOut = d < 0 || outMin < nowMin;
        const worked = checkedOut ? outMin - inMin : null;
        const ot = checkedOut && worked - 540 >= 30 ? worked - 540 : 0;
        addAtt.run(u.id, date, hm(inMin), checkedOut ? hm(outMin) : null, worked, late, ot, ot ? (d < -3 ? 'approved' : 'pending') : null, rand() < 0.3 ? 'cctv' : 'web');
      }
    }

    // ---------------------------------------------------------- Tasks & time
    const addTask = db.prepare(`INSERT INTO tasks (title, description, assigned_to, created_by, patient_id, due_date, priority, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const addLog = db.prepare('INSERT INTO time_logs (task_id, user_id, patient_id, started_at, ended_at, minutes, note) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const taskDefs = [
      ['Post-PRP follow-up call', telecaller, patients[1], 0, 'high', 'todo'],
      ['Prepare HydraFacial room for 4 PM', therapist, patients[2], 0, 'medium', 'in_progress'],
      ['Send treatment plan & quote', salesHead, patients[3], 1, 'high', 'todo'],
      ['Reconcile UPI collections for last week', accounts, null, -1, 'medium', 'done'],
      ['Order Minoxidil and Biotin (below reorder)', pharmacist, null, 0, 'high', 'todo'],
      ['Photo documentation – session 3', therapist, patients[0], -2, 'low', 'done'],
      ['Distribute pamphlets at RS Puram', fieldExec, null, 2, 'medium', 'todo'],
      ['Review laser session SOP with new staff', drPriya, null, 3, 'medium', 'todo'],
      ['Call back missed IVR calls', reception, null, 0, 'high', 'in_progress'],
    ];
    taskDefs.forEach(([title, who, pid, due, prio, status], i) => {
      const created = at(shiftDays(t, -int(1, 5)), '10:15');
      const id = Number(addTask.run(title, null, who, manager, pid, shiftDays(t, due), prio, status, created, status === 'done' ? at(shiftDays(t, due), '17:00') : null).lastInsertRowid);
      if (status !== 'todo') {
        for (let k = 0; k < int(1, 3); k++) {
          const d = shiftDays(t, -int(0, 3));
          const s = int(10 * 60, 16 * 60);
          const mins = int(10, 55);
          addLog.run(id, who, pid, at(d, hm(s)), at(d, hm(s + mins)), mins, null);
        }
      }
    });

    // ---------------------------------------------------------- CCTV cameras & AI events
    const addCam = db.prepare('INSERT INTO cameras (name, location, doctor_id, has_mic, mic_enabled, view_roles, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const cams = [
      addCam.run('Reception desk', 'reception', null, 0, 0, 'owner,manager,admin', 'online'),
      addCam.run('Waiting lounge', 'waiting', null, 0, 0, 'owner,manager,admin', 'online'),
      addCam.run('Dr. Priya – Consultation room 1', 'doctor', drPriya, 1, 1, 'owner,manager', 'online'),
      addCam.run('Dr. Arun – Consultation room 2', 'doctor', drArun, 1, 0, 'owner,manager', 'online'),
      addCam.run('Laser & HydraFacial room', 'treatment', null, 1, 0, 'owner,manager', 'online'),
      addCam.run('Pharmacy & stock room', 'pharmacy', null, 0, 0, 'owner,manager,admin', 'online'),
      addCam.run('Main entrance', 'entrance', null, 0, 0, 'owner,manager,admin', 'offline'),
    ].map((x) => Number(x.lastInsertRowid));
    const addEv = db.prepare(`INSERT INTO cctv_events (camera_id, type, severity, description, staff_id, confidence, source, acknowledged_by, acknowledged_at, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?, 'ai', ?, ?, ?)`);
    const evs = [
      [cams[0], 'reception_unattended', 'high', 'No staff at reception desk for 9 min while 3 visitors present', null],
      [cams[1], 'long_wait', 'medium', 'Patient waiting 27 min without being attended', null],
      [cams[4], 'phone_use', 'medium', 'Deepa Lakshmi using phone for 4 min during an active session', therapist],
      [cams[1], 'crowding', 'medium', '9 people in waiting area', null],
      [cams[5], 'restricted_entry', 'high', 'Unrecognised person entered Pharmacy & stock room', null],
      [cams[0], 'staff_arrival', 'low', 'Kavya S recognised entering the clinic', reception],
      [cams[3], 'door_open', 'low', 'Door left open for 12 min during a session', null],
      [cams[2], 'staff_idle', 'low', 'Staff idle for 18 min', null],
      [cams[0], 'no_uniform', 'low', 'Karthik Raja on floor without uniform/ID card', fieldExec],
    ];
    for (let d = -6; d <= 0; d++) {
      const date = shiftDays(t, d);
      const count = d === 0 ? 6 : int(2, 5);
      for (let i = 0; i < count; i++) {
        const [cam, type, sev, desc, staff] = pick(evs);
        const minute = d === 0 ? int(10 * 60, Math.max(10 * 60 + 5, nowMin - 5)) : int(10 * 60, 19 * 60);
        const acked = d < 0 || i === 0;
        addEv.run(cam, type, sev, desc, staff, Math.round((0.8 + rand() * 0.18) * 100) / 100, acked ? manager : null, acked ? at(date, hm(Math.min(minute + 20, 23 * 60))) : null, at(date, hm(minute)));
      }
    }
    for (const e of db.prepare(`SELECT e.*, c.name AS cam FROM cctv_events e LEFT JOIN cameras c ON c.id = e.camera_id WHERE e.acknowledged_at IS NULL AND e.severity != 'low'`).all()) {
      db.prepare(`INSERT INTO alerts (key, type, severity, title, message, link, created_at) VALUES (?, 'cctv', ?, ?, ?, '/cctv', ?)`)
        .run(`cctv:${e.id}`, e.severity, `CCTV: ${e.description.split(' while')[0]} – ${e.cam}`, e.description, e.occurred_at);
    }

    // ---------------------------------------------------------- Machines & sessions
    const addMachine = db.prepare('INSERT INTO machines (name, type, room, default_minutes) VALUES (?, ?, ?, ?)');
    const machines = [
      ['Diode Laser (Hair Removal)', 'Laser', 'Laser room', 20, 'Laser Hair Reduction'],
      ['Q-Switch Nd:YAG Laser', 'Laser', 'Laser room', 15, 'Q-Switch Laser'],
      ['HydraFacial MD', 'Facial', 'HydraFacial room', 45, 'Hydrafacial'],
      ['MNRF Machine', 'RF', 'Procedure room', 30, 'MNRF (Microneedling)'],
      ['PRP Centrifuge', 'Lab', 'Procedure room', 10, 'Bio Pro PRP'],
      ['LLLT Hair Laser Cap', 'Laser', 'Hair room', 20, 'ADT'],
    ].map(([name, type, room, mins, service]) => ({ id: Number(addMachine.run(name, type, room, mins).lastInsertRowid), mins, service }));
    const addSess = db.prepare(`INSERT INTO machine_sessions (machine_id, patient_id, operator_id, service_id, planned_minutes, started_at, ended_at, minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (let d = -6; d <= 0; d++) {
      const date = shiftDays(t, d);
      if (isSunday(date)) continue;
      for (const m of machines) {
        const sessions = m.id === machines[3].id && d === 0 ? 0 : int(1, 5);
        let cursor = int(10 * 60 + 30, 12 * 60);
        for (let i = 0; i < sessions; i++) {
          const mins = Math.max(5, m.mins + int(-3, 6));
          if (d === 0 && cursor + mins > nowMin - 5) break;
          addSess.run(m.id, pick(patients), pick([therapist, drPriya, drArun]), svc[m.service], m.mins, at(date, hm(cursor)), at(date, hm(cursor + mins)), mins);
          cursor += mins + int(20, 90);
        }
      }
    }
    if (nowMin > 10 * 60 + 30 && nowMin < 19 * 60) {
      addSess.run(machines[2].id, patients[2], therapist, svc['Hydrafacial'], 45, nowLocal(new Date(Date.now() - 12 * 60000)), null, null);
    }

    // ---------------------------------------------------------- SOPs
    const sop = (code, title, department, frequency, description, steps) => upsertSop({ code, title, department, frequency, description, steps: steps.map((s) => ({ text: s.replace(/ \(optional\)$/, ''), required: !s.endsWith('(optional)') })) });
    const walkInSop = sop('SOP-SAL-001', 'Walk-in capture & follow-up', 'sales', 'per_event', 'Every walk-in is captured in the ERP before they leave, and followed up on day 1, 3 and 7.', [
      'Greet the patient warmly and offer water within 1 minute',
      'Capture name, phone and concern in ERP → Walk-ins (before consultation)',
      'Check if already a patient or an open lead (ERP shows automatically)',
      'Book consultation with the free doctor; check in',
      'After consultation, record treatment plan and quoted price in the lead notes',
      'If not converted today, tell them the follow-up date (ERP sets day 1)',
      'Day 1 follow-up call; log the call in ERP',
      'Day 3 WhatsApp with before/after photos and offer (optional)',
      'Day 7 final follow-up; mark converted or lost with reason',
    ]);
    sop('SOP-OPS-001', 'Clinic opening checklist', 'operations', 'daily', 'Done by front desk by 9:45 AM.', [
      'Unlock, switch on lights, AC and music', 'Check CCTV screens are live (all cameras)', 'Switch on machines and run self-test',
      'Check today\'s appointments and confirm by WhatsApp', 'Check follow-ups due today and assign to tele-caller', 'Reception desk clean, brochures stocked (optional)',
    ]);
    sop('SOP-CLN-001', 'Laser session protocol', 'clinical', 'per_event', 'For Diode / Q-Switch laser sessions.', [
      'Verify patient identity and consent form', 'Check skin type and patch-test record', 'Start machine timer in ERP → Machines',
      'Eye protection for patient and operator', 'Apply cooling gel; run session as per settings', 'Stop machine timer; note settings used',
      'Post-care instructions and sunscreen advice', 'Book next session before patient leaves',
    ]);
    sop('SOP-ADM-001', 'Clinic closing checklist', 'operations', 'daily', 'Done by admin by 7:15 PM.', [
      'Match cash/UPI/card collections with ERP billing', 'Stock out entries for consumables used today', 'Switch off machines and AC',
      'Check all CCTV cameras recording overnight', 'Lock pharmacy and main door',
    ]);
    sop('SOP-HR-001', 'New staff joining', 'admin', 'per_event', 'Nobody starts work before this checklist is complete.', [
      'Collect police clearance certificate (PCC)', 'Verify original Aadhaar and PAN; keep copies', 'Collect 6 months bank statements or payslips',
      'Verify 10th, 12th, UG (and PG if any) marksheets', 'Explain 90-day probation, pay-hold and LOP rule', 'Sign employment agreement',
      'Create ERP login; add to org chart', 'Day 1 induction and SOP training',
    ]);
    const addRun = db.prepare('INSERT INTO sop_runs (sop_id, user_id, ref, checked, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?)');
    const wsteps = db.prepare('SELECT id FROM sop_steps WHERE sop_id = ? ORDER BY step_no').all(walkInSop).map((s) => s.id);
    addRun.run(walkInSop, reception, 'Walk-in: Saranya', JSON.stringify(wsteps.slice(0, 6)), at(shiftDays(t, -1), '12:10'), null);

  });
  return true;
}

/**
 * Sample spending for the last 3 months, so the Expenses page has something to show until the clinic enters real spends.
 * Runs once (setting 'expenses_sample_loaded'); deleting the sample rows later does not bring them back.
 */
export function seedSampleExpenses() {
  if (getSetting('expenses_sample_loaded')) return false;
  if (db.prepare('SELECT COUNT(*) AS n FROM expenses').get().n) { setSetting('expenses_sample_loaded', true); return false; }
  let s = 20261214;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const between = (a, b) => Math.round((a + r() * (b - a)) / 100) * 100;
  const owner = db.prepare(`SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1`).get()?.id ?? null;
  const salaries = db.prepare(`SELECT COALESCE(SUM(salary), 0) AS n FROM users WHERE active = 1 AND role != 'owner'`).get().n || 240000;
  const add = db.prepare(`INSERT INTO expenses (date, category, description, vendor, amount, gst_amount, with_bill, bill_no, payment_method, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const t = today();
  const now = new Date(t + 'T00:00:00');
  let bill = 1000;
  tx(() => {
    for (let back = 2; back >= 0; back--) {
      const m = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const ym = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      const day = (d) => `${ym}-${String(d).padStart(2, '0')}`;
      const rows = [
        [day(1), 'Salaries', 'Staff salaries (previous month)', 'Bank transfer', salaries, 0, 1, 'bank'],
        [day(5), 'Rent', 'Clinic rent', 'Building owner', 85000, 0, 1, 'bank'],
        [day(8), 'Electricity & water', 'TNEB electricity bill', 'TANGEDCO', between(17000, 24000), 0, 1, 'upi'],
        [day(10), 'Software & internet', 'Internet + software subscriptions', 'ISP', 3540, 540, 1, 'upi'],
        [day(12), 'Products & consumables', 'Serums, sunscreens and peel kits', 'Derma distributor', between(28000, 46000), null, 1, 'bank'],
        [day(15), 'Marketing', 'Meta ads', 'Meta', between(20000, 32000), null, 1, 'card'],
        [day(20), 'Products & consumables', 'Laser gel, gloves, cotton and syringes', 'Medical supplier', between(9000, 16000), null, 1, 'upi'],
        [day(3), 'Housekeeping', 'Cleaning staff and supplies', 'Local vendor', between(6000, 9000), 0, 0, 'cash'],
        [day(9), 'Staff welfare', 'Tea, snacks and water cans', 'Local shop', between(3000, 5000), 0, 0, 'cash'],
        [day(18), 'Miscellaneous', 'Courier, printing and small repairs', 'Various', between(1500, 4000), 0, 0, 'cash'],
        [day(25), 'Miscellaneous', 'Auto / travel for bank and supplier visits', 'Various', between(800, 2000), 0, 0, 'cash'],
      ];
      if (back !== 1) rows.push([day(22), 'Machine service & repairs', 'Diode laser service visit', 'Machine vendor', between(8000, 15000), null, 1, 'bank']);
      for (const [date, category, description, vendor, amount, gst, withBill, method] of rows) {
        if (date > t) continue;
        const gstAmount = gst === null ? Math.round((amount * 18) / 118) : gst;
        add.run(date, category, description, vendor, amount, withBill ? gstAmount : 0, withBill, withBill ? `SB-${bill++}` : null, method, owner);
      }
    }
  });
  setSetting('expenses_sample_loaded', true);
  return true;
}

// `npm run seed` creates demo data in an empty database.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(seedIfEmpty() ? 'Demo data created.' : 'Database already has users; nothing seeded. Delete server/data/ to reset.');
}
