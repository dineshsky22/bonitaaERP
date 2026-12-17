# Bonitaa ERP — Skin & Hair Clinic

A web ERP for Bonitaa Skin & Hair Clinic. It covers patients, appointments, billing, inventory with barcodes, machine usage, CCTV/AI monitoring, staff HR (attendance, leave, OT, payroll, hiring, probation), SOP checklists and a Claude assistant for the owner and managers.

- **Frontend:** React 18 + Vite (`client/`), black & gold theme matching bonitaa.co.in
- **Backend:** Node.js + Express REST API (`server/`)
- **Database:** SQLite via Node's built-in `node:sqlite` (`server/data/bonitaa.db`). Nothing extra to install.
- **Auth:** JWT login with role-based access
- **AI:** Claude (`claude-opus-5-5`) through the Anthropic SDK, read-only tools over ERP data

Requires **Node.js 22.5 or newer** (built with Node 26).

## Getting started

```bash
npm run install:all   # install root, server and client packages
npm run dev           # API on :4600 + web app on :5173
```

Open http://localhost:5173. On first start the database is created and filled with demo data (about 25 days of history). To reset the demo, stop the server and delete `server/data/`.

### Logins

A fresh install starts with the demo team below. On the clinic's own database the demo staff are disabled and the real staff (doctors, therapists, admin) were added in **Staff & logins**; their passwords are not kept in this file.

Main login (Owner, sees everything): **Login ID `bonitaacrm@123`**, password **`test@321`**. The login page has no demo buttons; the other accounts below still work if typed in.

| Person | Role | Email | Password |
|---|---|---|---|
| Admin | Owner | `bonitaacrm@123` | `test@321` |
| Anitha Mohan | Clinic manager | manager@bonitaa.com | manager123 |
| Suresh Babu | Admin & Finance head | admin@bonitaa.com | admin123 |
| Vignesh Ramesh | Sales head | sales@bonitaa.com | sales123 |
| Dr. Priya Raman | Doctor head | priya@bonitaa.com | doctor123 |
| Dr. Arun Kumar | Doctor | arun@bonitaa.com | doctor123 |
| Kavya S | Front desk | reception@bonitaa.com | reception123 |
| Manoj Kumar | Pharmacist | pharmacy@bonitaa.com | pharmacy123 |
| Deepa Lakshmi | Laser therapist (staff) | therapist@bonitaa.com | staff123 |
| Priya Dharshini | Tele-caller (sales) | telecaller@bonitaa.com | sales123 |
| Karthik Raja | Field marketing (sales) | field@bonitaa.com | sales123 |
| Lavanya M | Accounts (staff) | accounts@bonitaa.com | staff123 |
| Sneha R | Front desk, **on probation** | sneha@bonitaa.com | staff123 |
| Gokul Nathan | Therapy assistant, **onboarding** (documents pending) | gokul@bonitaa.com | staff123 |

**Change these passwords before real use.**

## Modules

**High priority**
| Module | What it does |
|---|---|
| CCTV & AI monitor (`/cctv`) | CCTV → AI → ERP. The AI flags staff-activity events; medium/high events alert the owner; every event is logged with who acknowledged it. Camera settings: AI on/off, mic, doctor room, who can view. A demo simulator creates events until the real AI box is connected. |
| Bonitaa AI (`/assistant`) | Owner and managers ask in plain English about leads, billing, attendance, stock, machine usage and CCTV alerts. It can summarise the day and draft WhatsApp follow-ups. Claude only reads data and cannot change anything. Quick reports work without Claude. |
| Org chart (`/org-chart`) | Vendors – Owner – Clients on top, then Manager, then Sales / Doctor / Admin heads and their staff. Built live from Staff & logins. Click a box to see what that role decides. |
| ERP module map (`/module-map`) | Owner → Business consultant → Sales (digital → leads, offline → visibility), Operations, Admin & Finance. One line per module. |

**Medium priority**
| Module | What it does |
|---|---|
| Walk-ins (`/walk-ins`), CRM area, off by default | 30-second capture at the desk (registers the patient and checks them in if wanted), follow-up queue with walk-ins first, conversion by source, walk-in SOP. |
| Leads / CRM (`/leads`), CRM area, off by default | Kanban new → contacted → visited → converted / lost (lost needs a reason). Follow-ups are scheduled automatically on day 1, 3 and 7. Converting creates the patient record. |
| Calls & IVR (`/calls`), CRM area, off by default | Welcome greeting and menu (editable, playable in the browser). Every call is logged against the patient or lead; unknown numbers become leads; missed calls raise call-back alerts. |
| Tasks & time (`/tasks`) | Tasks linked to the patient, start/stop timer, manual time, time report per staff member. |
| Attendance & leave (`/hr/attendance`) | Check-in/out from the top bar, late marks, today's board, leave with balances, OT approval. |
| GPS check-in | Check-in / check-out reads the phone's GPS and records the distance from the clinic. Inside the radius (100 m by default) shows "At clinic"; outside is flagged with an owner alert, or blocked if you choose. Field staff can be allowed anywhere. The attendance board has a map view for any day. Set the clinic location in **Settings → GPS check-in** (one click from inside the clinic). Browsers only give GPS on HTTPS or localhost. Demo positions are filled in for the seeded history. |
| CCTV recordings (`/cctv`) | Pick a camera, date (last 30 days) and time to play back footage, with AI events marked on the timeline; "View clip" on any AI event jumps there; export a 2-minute clip. **Demo player:** connect the NVR's playback stream and clip export to show real video. |
| Payroll (`/hr/payroll`) | Monthly pay from attendance: LOP, OT, probation pay-hold, payslips, month finalisation. |
| Hiring checklist (`/hr/hiring`) | PCC, Aadhaar, PAN, 6 months bank statements/payslips, 10th, 12th, UG, PG (optional) and signed agreement. Scan upload, "original verified", printable agreement. **Probation cannot start until every required document is verified.** |
| Probation (`/hr/probation`) | 90-day tracker with attendance, late days, LOP, pay held. Owner decides hire / don't hire. |
| Doctors (`/doctors`) | Weekly schedules, patient load today and this week, consultation-room camera and mic (visible only to that doctor, the manager and the owner). |
| Machine usage (`/machines`) | Start/stop per patient session with a live timer; daily minutes, utilisation and session log per machine. Air conditioners can be added too: turn on / off to track their running time. |
| Inventory & barcodes (`/inventory`) | Products, consumables, medicines; Code 128 label printing; scan station for USB scanners (and the camera where the browser supports it); stock movement log. |
| Owner alerts (`/alerts`) | Missed follow-ups, low stock, doctor overdue (late appointments and tasks), idle machines (3 h+), missed calls, CCTV flags, HR (probation ending, pending leave). Checked every 3 minutes. |
| SOPs & checklists (`/sops`) | Paste an SOP as text and it becomes a checklist. Required steps are enforced. SOP sync webhook. |

Also: patients, appointments, billing (GST invoices, part payments), services, staff & logins, settings.

## Billing, GST and barcode scanning

- **Staff on the bill:** each bill records who consulted and who closed the deal (not printed). **Billing → Staff-wise sales** totals them per month for incentives. Only Owner / Admin can change the names later.
- **Full or part payment:** choose it on each bill. Full payment collects the whole total; part payment takes an advance and the rest is recorded later with `Record payment`.
- **GST:** each service has a SAC code and each product an HSN code, both with a GST rate. Bills show taxable value, CGST + SGST (same state) or IGST (patient GSTIN from another state), and print as a *Tax Invoice* with a GST summary. Settings → Billing & GST: turn GST on/off, prices with or without GST, clinic state code. Put the clinic GSTIN in Settings → Clinic. Demo rates (consultation 0%, treatments 18%, medicines 5%, products 18%) must be confirmed with the clinic's CA.
- **Barcode-only billing:** medicines and products can only be added to a bill by scanning. Any USB/Bluetooth scanner gun works with no setup (codes typed by hand are refused); in the Android app, *Scan with camera* opens the phone camera. A *Demo scanner* is available for presentations; turn it off in Settings when going live. All scan sources feed one function (`emitScan` in `client/src/scanner.js`), so a new scanner device only needs to call it.

## Live GPS while checked in (GPS lost → leave)

After checking in from the Android app, the phone sends its location every 5 minutes until check-out. Time with GPS off, no signal or outside the clinic is *GPS lost* (gaps under 10 minutes are ignored). When a day's GPS-lost time reaches 30 minutes, the day becomes **Leave (GPS)**: counted as loss of pay in payroll, with an owner alert. Managers see a *Live GPS* column and a timeline on Attendance → Today and can excuse a day (e.g. phone battery died). All numbers and the action (leave or alert only) are in Settings → GPS check-in → Live GPS. Desk check-ins from a computer are not tracked.

Demo: today's check-ins and pings are filled with demo data (one person's phone goes silent for 45+ minutes). Turn off with *Demo data* in the same settings at go-live. The app pings while it is open; pings while the app is closed need background location in the installed APK (`expo-task-manager`), which only needs to call the same `POST /api/hr/attendance/ping`.

## Doctor schedule

`/doctors/schedule`: one doctor's day in one place. Appointments on a timeline with their length, free time between them (click *Book* to open a new appointment with doctor, date and time filled in), a *Now* line, tasks due or overdue (shown to the doctor and managers), and the week with booked vs free time per day. Doctors open their own schedule by default.

## Doctor performance (CCTV microphone)

`/doctors/performance` (owner, admin, managers): a 0–100 score per doctor with the reasons behind it. 40% consultation quality from the consultation-room microphone (explained treatment, aftercare and cost; took consent; answered the patient's questions; clarity; empathy; interruptions), 15% consultation length (8–20 min target), 15% reliability (completed vs booked), 20% conversion to a paid treatment within 30 days, 10% tasks done on time. Weekly quality trend, flags to discuss and the latest consultation notes.

The CCTV/AI box sends one summary per consultation to `POST /api/integrations/cctv/consult-audio` (`x-api-key`): `{ appointment_id | doctor_id | camera_id, duration_sec, doctor_talk_pct, explained_treatment, explained_aftercare, explained_cost, took_consent, questions_asked, questions_answered, clarity, empathy, interruptions, summary }`. Rooms with the microphone switched off in the ERP are refused. Only scores and a one-line summary are stored. Until the box is connected, demo summaries are generated (same *Demo data* switch as live GPS).

## Live CCTV (go2rtc)

The DVR sends RTSP, which browsers cannot play, so the free **go2rtc** program runs on an always-on clinic PC next to the ERP and turns each camera into WebRTC (video + sound). The ERP checks login, camera permission and the location rule, then passes the browser's request to go2rtc; go2rtc's own API stays on `127.0.0.1`.

Setup on the clinic PC (CCTV page → **Live setup**, owner / admin):
1. Download go2rtc for Windows from github.com/AlexxIT/go2rtc/releases.
2. Fill in the DVR brand, IP, RTSP port, login and number of cameras, then **Make go2rtc.yaml** and download it. Test camera 1 in VLC with the address shown. The DVR password goes into the file only; the ERP does not store it.
3. Put `go2rtc.yaml` next to `go2rtc.exe`, start it, and allow it through Windows Firewall (port 8555, private network).
4. **Add the DVR cameras**: one ERP camera per channel (cam1 … camN), with room names; the sample cameras can be removed.

**Location rule:** owner / admin can watch from anywhere (switchable); everyone else only from the clinic network, or on a phone inside the clinic GPS area (switchable). Sound plays only for rooms whose microphone is switched on. Who can see each camera is set per camera.

## Expenses (how we spend)

`/expenses` (owner, admin, managers): each month's money collected from bills (split into treatment and product sales) against money spent. Spends are entered with a category, vendor, payment method and whether there was a **bill / GST invoice** or not, so the page shows how much was spent with a bill and how much without. Includes spend by category, the last 6 months, and input GST from purchase bills. Three months of sample spends are added once on a new database; delete or edit them when real spends are entered.

## Product purchase bills

On **Billing → Product bill**, a person who only buys products is billed with just a name and phone number. They are saved as a **customer**, not a patient, so the purchase is not counted as a consultation or a new patient, and the bill only takes barcode-scanned products. If the same phone number later books an appointment or is registered as a patient, the same record becomes a patient. In **Inventory → Scan station**, scanning a pack that is not in the stock list offers to add it with the pack's own barcode.

**Scan-in rule (stops outside products being sold):** every product that comes into the clinic is scanned in at Inventory → Scan station with the scanner gun or camera. Staff cannot add stock by typing; only the owner / admin can correct stock by hand or change a barcode. At billing, a pack that is not clinic stock (unknown barcode, or 0 in stock) cannot be billed, and the owner gets a *Product not from clinic stock* alert with who scanned it and when. A bill with only products is always saved as a product sale, even if "Consultation / treatment" was chosen.

## Revenue projections

`/reports/projections` (owner, admin, managers): actual collections and projections by quarter and financial year (April–March), year-on-year change, pending dues and a what-if growth slider. Method: trend of the last 12 months of collections × the usual busy/quiet months. While the ERP has under 12 months of billing, earlier months use clearly marked demo figures (Settings → Billing & GST to turn off). Past monthly sales from the old software can be loaded with `PUT /api/reports/history` `{ "months": { "2025-04": 125000 } }` and count as real months.

## CRM area (switched off)

Bonitaa runs its CRM as a separate product, so the ERP's own CRM pages (Walk-ins, Leads, Calls & IVR) are **switched off** by default: **Settings → Clinic → ERP areas**. While off they are hidden from the menus (website and app), the access checkboxes, the dashboard, owner alerts and Claude's reports, and their API (`/api/leads`, `/api/calls`, the IVR webhook) answers 404. The code and any old data stay; ticking the box brings them back. Front desk books through Patients and Appointments.

## Roles & access

**Roles & access** (`/roles`, Owner and Admin only) is where roles are managed. A role is a named set of modules.

- **New role:** give it a name (e.g. Senior therapist, Telecaller, Branch manager), optionally start from an existing role's modules, and tick the modules it opens.
- **Edit a role:** rename it or change its modules. The change applies to everyone with that role at their next page load. Built-in roles can go **Back to default**.
- **Delete:** only roles you created, and only when nobody has that role.
- **Owner** and **Admin & Finance** always have full access and cannot be limited, so someone can always manage the ERP.

Built-in roles and their default modules:

| Role | Main screens |
|---|---|
| Manager | Everything except staff logins, roles and settings |
| Front desk | Appointments, patients, billing |
| Doctor | Own appointments and consult notes, patients, own schedule, own room camera, machines, tasks |
| Pharmacist | Inventory (stock in), billing |
| Sales | Appointments, patients |
| Staff | Tasks, attendance & leave, machines, stock usage |

Everyone can check in/out, apply for leave and see the org chart and module map.

How access is checked: built-in roles left as shipped are checked by role name. A role you created, or a built-in role whose modules you changed, is checked by module: the person gets the full features of each module and nothing else. The server enforces this, not only the menu.

### Staff & logins

Staff and logins are separate (Owner / Admin only):

- **Staff** tab: everyone who works at the clinic (name, phone, job title, reporting line, salary, shift). They do not need a login.
- **Logins** tab: the few people who use the ERP. Pick a staff member, then set the login ID, password, role and access. "Remove login" keeps the person on the staff list. You cannot remove your own login.

Staff without a login cannot check in themselves: enter their attendance in **Attendance & leave**, or payroll counts them absent.

**Access** per person:

- **Same as role:** the role's modules from Roles & access.
- **Custom:** tick extra or fewer modules for this one person.

Staff & logins, Roles & access, Settings and delete / finalise actions always stay with Owner and Admin. The module list is in `server/src/modules.js`; roles are stored in the `roles` table.

## HR rules — to confirm with Nitin

The brief says "LOP → 1x, no LOP → 2x". The ERP reads it as:

- Leave **applied** as LOP: 1 day's pay deducted per day.
- Absent **without applying**: 2 days' pay deducted per day.
- During the 90-day probation, **20%** of monthly pay is held and released in the month of confirmation.

All of these are editable in **Settings → HR rules**, along with shift hours, grace time, OT rate and leave quota. Tick "Rules confirmed" once agreed.

## Android app (`mobile/`)

React Native (Expo SDK 58) app with **every ERP module**, using the same API and logins as the website.

- **Native screens** (built for the phone): **Today** (GPS check-in / check-out against the clinic geofence, distance from the clinic, worked hours, running task timer), **Attendance** (month view with the location of each check-in), **Leave** (balances, apply, status) and **Tasks** (start / stop timer, mark done).
- **Menu tab:** every other module (dashboard, appointments, patients, billing, inventory, CCTV, payroll, hiring, staff & logins, roles & access, settings, …), filtered by the person's access. Each opens inside the app already signed in, using the website's mobile layout without its sidebar. Printing (invoices, payslips, labels) goes to the phone's print / save-as-PDF.
- Plan: convert the most-used Menu modules into native screens one by one.

The app loads modules from the ERP server, so after changing the website run `npm run build` so the server (`:4600`) serves the new version.

Try it on a phone:

1. Start the ERP (`npm run dev`) on a laptop connected to the same Wi-Fi as the phone.
2. Install **Expo Go** from the Play Store on the phone.
3. Run `npm run mobile`, then scan the QR code with Expo Go.
4. On the login screen, tap **Server: … change** and enter the laptop's address, e.g. `http://192.168.1.4:4600` (find it with `ipconfig`). If the phone cannot connect, allow Node.js through Windows Firewall on private networks.

Preview on the laptop without a phone: `npm run mobile:web` opens the app in the browser (press F12 → device toolbar for a phone-sized view). Phone-only features (secure storage, native print) fall back to browser versions there.

Clinic location for GPS check-in: sign in to the app as admin while standing inside the clinic, then **Today → Set clinic location here** (or Settings → GPS check-in on the website).

APK for installing without Expo Go: `npx eas-cli@latest build -p android --profile preview` (needs a free Expo account). For real use, host the ERP on a server with HTTPS and set that address in the app.

## Claude assistant setup

On the machine that runs the server, either:

```bash
ant auth login                  # browser sign-in, no key to copy
# or
export ANTHROPIC_API_KEY=sk-ant-...
```

Then restart the server. **Settings → Claude & integrations** shows the connection status. Questions, and the ERP figures needed to answer them, are sent to Anthropic's API.

## Integrations (webhooks)

Each request needs the header `x-api-key: <integration key>`. The key is in **Settings → Claude & integrations**, or set it with the `INTEGRATION_KEY` env var.

| Source | Endpoint | Body (JSON) |
|---|---|---|
| CCTV AI box / vision service | `POST /api/integrations/cctv/events` | `{ "type": "reception_unattended", "camera_id": 1, "severity": "high", "description": "…", "confidence": 0.9 }` |
| IVR provider (Exotel, Knowlarity, MyOperator…), only while the CRM area is on | `POST /api/integrations/ivr/calls` | `{ "from_number": "9876543210", "status": "answered" \| "missed", "ivr_option": "1", "duration_sec": 120 }` |
| SOP sync | `POST /api/integrations/sops` | `{ "sops": [{ "code": "SOP-OPS-001", "title": "…", "steps": ["…", "…"] }] }` |

Until real CCTV and IVR are connected, the demo simulators (CCTV page and "Simulate incoming call") produce realistic data.

## Production

```bash
npm run build   # builds client/dist
npm start       # Express serves the API and the built app on :4600
```

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4600` | HTTP port |
| `DATA_DIR` | `server/data` | Folder for the database and uploaded documents. **In production, set it to a folder outside the code** (e.g. `/var/lib/bonitaa-erp`) so deploying new code never touches the data |
| `DB_PATH` | `DATA_DIR/bonitaa.db` | Only if the database file must be somewhere else |
| `JWT_SECRET` | random, made on first start | Signs the logins. Set it to use your own long random value |
| `ANTHROPIC_API_KEY` | – | Claude assistant (or use `ant auth login`) |
| `INTEGRATION_KEY` | generated | Webhook key for CCTV / IVR / SOP |

Back up `DATA_DIR` daily (it holds the database and the uploaded hiring documents in `uploads/`).

### Deploying on a server

1. Install Node.js (LTS, 22.5 or newer), clone the repo and run `npm run install:all`, then `npm run build`.
2. Create the data folder outside the code and set `DATA_DIR` to it.
3. Run `npm start` under a process manager (pm2 or systemd) so it restarts by itself.
4. Put nginx or Caddy in front with a domain and **HTTPS**. GPS check-in only works over HTTPS.
5. A new install starts with demo data and the demo passwords above. **Sign in and change the owner password, and remove the demo logins, before opening it to anyone.**

Live CCTV needs go2rtc and the ERP on the same machine as described in *Live CCTV*, so it does not work from a cloud server without a secure link to the clinic network.

## Notes

- Service prices in the demo data are placeholders. Set the real ones in Services.
- Consultation-room cameras and mics record sensitive health information. Put a notice in each room and keep viewing limited to the doctor, manager and owner (the default).
