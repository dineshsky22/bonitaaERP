import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { PrintHeader } from '../components/ui.jsx';
import { useAuth } from '../auth.jsx';

/** Shown in place of the CRM pages while the CRM area is switched off (Settings → Clinic → ERP areas). */
const SEPARATE_CRM = [{ name: 'Separate Bonitaa CRM', items: [
  ['Bonitaa CRM', null, 'Leads, walk-ins, calls and IVR run in the separate Bonitaa CRM. Patients and appointments are booked in the ERP at the front desk.'],
] }];

/** One line per module on what it does for Bonita. */
const BRANCHES = [
  {
    name: 'Sales', icon: 'funnel', tone: 'sales',
    groups: [
      { name: 'Digital marketing → Leads', items: [
        ['Leads (CRM)', '/leads', 'Every Instagram, Facebook, Google and website enquiry tracked new → contacted → visited → converted / lost.'],
        ['Calls & IVR', '/calls', 'The IVR welcome message greets every caller; each call is logged against the lead or patient and missed calls trigger call-backs.'],
      ] },
      { name: 'Offline → Visibility', items: [
        ['Walk-ins', '/walk-ins', 'Walk-ins convert best, so each one is captured at the desk and followed up on day 1, 3 and 7.'],
        ['Conversion by source', '/walk-ins', 'Shows which channel (walk-in, referral, camp, hoarding, digital) brings patients who pay.'],
      ] },
    ],
  },
  {
    name: 'Operations', icon: 'doctor', tone: 'ops',
    groups: [
      { name: 'Clinic floor', items: [
        ['Appointments', '/appointments', 'Day schedule per doctor with check-in → consult → bill, no double booking.'],
        ['Patients', '/patients', 'One record per patient: visits, diagnosis, prescriptions, bills and dues.'],
        ['Doctors', '/doctors', 'Doctor schedules, patient load, and CCTV/mic access for each doctor’s room.'],
        ['Doctor schedule', '/doctors/schedule', 'Each doctor’s day: booked slots, free slots to book, and their tasks.'],
        ['Doctor performance', '/doctors/performance', 'A score per doctor from consultation-room audio, punctuality, conversion and task follow-through.'],
        ['Machine usage', '/machines', 'Start/stop timer per session; daily minutes and idle machines per machine.'],
        ['Inventory & barcodes', '/inventory', 'Scan to stock in/out products and consumables; low-stock and expiry alerts.'],
        ['SOPs & checklists', '/sops', 'Every SOP becomes a step-by-step checklist staff tick off in the ERP.'],
      ] },
      { name: 'Monitoring', items: [
        ['CCTV & AI monitor', '/cctv', 'AI watches the cameras for staff activity and logs every flagged event.'],
        ['Owner alerts', '/alerts', 'Low stock, idle machines, CCTV flags, GPS and HR items in one list.'],
      ] },
    ],
  },
  {
    name: 'Admin & Finance', icon: 'payroll', tone: 'admin',
    groups: [
      { name: 'Money', items: [
        ['Billing', '/billing', 'Barcode-scanned GST invoices for services and products, full or part payment, dues and daily collections.'],
        ['Expenses', '/expenses', 'How we spend: money collected vs spent each month, with-bill vs without-bill spends, by category.'],
        ['Revenue projections', '/reports/projections', 'Quarterly and yearly (April–March) collections, actual and projected.'],
        ['Payroll', '/hr/payroll', 'Monthly salary with LOP, overtime and probation pay-hold worked out from attendance.'],
      ] },
      { name: 'People', items: [
        ['Attendance & leave', '/hr/attendance', 'Check-in/out, late marks, leave requests, overtime approval.'],
        ['Tasks & time', '/tasks', 'Tasks per staff member linked to the patient, with a timer for time spent.'],
        ['Hiring checklist', '/hr/hiring', 'No joining until PCC, ID proofs, bank statements, marksheets and agreement are verified.'],
        ['Probation', '/hr/probation', '90-day review with attendance and LOP record, ending in a hire / don’t-hire decision.'],
      ] },
    ],
  },
];

export default function ModuleMap() {
  const { features } = useAuth();
  const branches = BRANCHES.map((b) => (b.tone === 'sales' && !features.crm ? { ...b, name: 'Sales (separate CRM)', groups: SEPARATE_CRM } : b));
  return (
    <div className="stack">
      <PrintHeader title="ERP module map" />
      <div className="toolbar no-print">
        <p className="muted">How the ERP is organised for Bonita. Click a module to open it.</p>
        <button className="btn" onClick={() => window.print()}><Icon name="print" size={18} /> Print</button>
      </div>
      <div className="mm">
        <div className="mm-root">
          <div className="mm-box mm-owner"><span className="muted small">Top</span><b>Owner</b></div>
          <div className="org-line" />
          <div className="mm-box mm-consult"><span className="muted small">Advises the owner</span><b>Business consultant</b></div>
          <div className="org-line" />
          <div className="mm-box mm-ai"><Icon name="sparkle" size={16} /> <Link to="/assistant"><b>Ask Claude</b></Link> <span className="muted small">across all modules</span></div>
          <div className="org-line" />
        </div>
        <div className="mm-branches">
          {branches.map((b) => (
            <section key={b.name} className={`card mm-branch mm-${b.tone}`}>
              <h3 className="row-gap"><Icon name={b.icon} /> {b.name}</h3>
              {b.groups.map((g) => (
                <div key={g.name} className="mm-group">
                  <div className="mm-group-name">{g.name}</div>
                  <ul>
                    {g.items.map(([label, to, line]) => (
                      <li key={label}>{to ? <Link to={to} className="strong link">{label}</Link> : <b>{label}</b>}<span> {line}</span></li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
