import { useRef, useState } from 'react';
import { useApi } from '../hooks.js';
import { ErrorNote, Loading, PrintHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { DEPT_LABEL } from '../format.js';

/** What each role decides. Edit here as the owner confirms. */
const DECIDES = {
  owner: { title: 'Owner', points: ['Final say on prices, packages and offers above the manager’s limit', 'Hiring and firing; confirms staff after probation', 'Budgets, large expenses, new machines and branches', 'Signs vendor contracts', 'Reviews dashboard, alerts and CCTV flags daily'] },
  vendor: { title: 'Vendors', points: ['Supply products, consumables and machines on agreed terms', 'Decide delivery schedule and service visits within the contract', 'Report to the Owner (contracts) and Admin head (orders, payments)'] },
  client: { title: 'Clients (patients)', points: ['Choose treatment after consultation and give consent', 'Choose appointment times and payment method', 'Their feedback and reviews guide the Owner and Manager'] },
  manager: { title: 'Clinic Manager', points: ['Runs daily operations across Sales, Doctors and Admin', 'Approves leave, overtime and staff schedules', 'Discounts up to the agreed limit; escalates the rest to the Owner', 'Makes sure every SOP checklist is followed', 'First responder to owner alerts'] },
  sales: { title: 'Sales head', points: ['Assigns leads to tele-callers and field staff', 'Sets follow-up targets: walk-ins first, day 1 / 3 / 7', 'Plans digital campaigns (leads) and offline activity (visibility)', 'Approves offers within the manager’s limits'] },
  clinical: { title: 'Doctor head', points: ['Treatment protocols and clinical SOPs', 'Doctor and therapist schedules', 'Machine usage rules and session times', 'Clinical quality, consent and patient safety'] },
  admin: { title: 'Admin & Finance head', points: ['Billing, collections and daily cash/UPI reconciliation', 'Payroll, attendance and leave records', 'Stock purchase within budget; vendor payments', 'Hiring documents: PCC, ID proofs, marksheets, agreement'] },
  staff: { title: 'Staff', points: ['Follow the SOP checklists for their role', 'Front desk: capture every walk-in, book slots', 'Tele-callers: call leads in the order the ERP shows', 'Therapists: run machine timers for every session'] },
};

function Node({ person, kind, onPick, selected, external }) {
  return (
    <button className={`org-node ${external ? 'org-ext' : ''} ${selected ? 'org-sel' : ''} org-${kind}`} onClick={() => onPick(kind)}>
      {external ? <span className="strong">{person.name}</span> : <>
        <span className="org-title">{person.title}</span>
        <span className="strong">{person.name}</span>
      </>}
    </button>
  );
}

export default function OrgChart() {
  const { data, error } = useApi('/users/directory');
  const [picked, setPick] = useState('owner');
  const decidesRef = useRef(null);
  // On phones the "decides" card sits under the chart, so show it after a tap.
  const setPicked = (kind) => {
    setPick(kind);
    const el = decidesRef.current;
    if (el && window.matchMedia('(max-width: 600px)').matches) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;

  const owner = data.find((u) => u.role === 'owner');
  const manager = data.find((u) => u.role === 'manager');
  // One branch per department under the manager (or the owner when there is no manager).
  // A department head is someone in that department who reports to the top person and has people under them.
  const top = manager || owner;
  const below = data.filter((u) => u.id !== owner?.id && u.id !== manager?.id);
  const ORDER = ['sales', 'clinical', 'admin', 'management'];
  const depts = [...new Set(below.map((u) => u.department || 'other'))].sort((a, b) => (ORDER.indexOf(a) + 1 || 9) - (ORDER.indexOf(b) + 1 || 9));
  const branches = depts.map((dep) => {
    const people = below.filter((u) => (u.department || 'other') === dep);
    const head = people.find((u) => u.reports_to === top?.id && people.some((p) => p.reports_to === u.id));
    const rank = (u) => (u.role === 'doctor' ? 0 : 1);
    return { dep, head, staff: people.filter((u) => u !== head).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) };
  });
  const d = DECIDES[picked] || DECIDES.staff;

  return (
    <div className="stack">
      <PrintHeader title="Organisation chart" />
      <div className="toolbar no-print">
        <p className="muted">Who reports to whom. Tap any box to see what that role decides. Built from Staff &amp; logins, so it updates when people join or move.</p>
        <button className="btn" onClick={() => window.print()}><Icon name="print" size={18} /> Print</button>
      </div>
      <div className="grid-2 wide-left">
        <section className="card org-card">
          <div className="org">
            <div className="org-top">
              <Node person={{ name: 'Vendors' }} kind="vendor" external onPick={setPicked} selected={picked === 'vendor'} />
              <span className="org-dash" aria-hidden="true" />
              {owner && <Node person={owner} kind="owner" onPick={setPicked} selected={picked === 'owner'} />}
              <span className="org-dash" aria-hidden="true" />
              <Node person={{ name: 'Clients (patients)' }} kind="client" external onPick={setPicked} selected={picked === 'client'} />
            </div>
            <div className="org-line" />
            {manager && <Node person={manager} kind="manager" onPick={setPicked} selected={picked === 'manager'} />}
            <div className="org-line" />
            <div className="org-branches">
              {branches.map(({ dep, head, staff }) => (
                <div key={dep} className="org-branch">
                  {head
                    ? <Node person={head} kind={dep} onPick={setPicked} selected={picked === dep} />
                    : <Node person={{ name: DEPT_LABEL[dep] || 'Other' }} kind={dep} external onPick={setPicked} selected={picked === dep} />}
                  <div className="org-staff">
                    {staff.map((s) => (
                      <button key={s.id} className={`org-mini ${picked === 'staff' ? 'org-sel' : ''}`} onClick={() => setPicked('staff')}>
                        <span>{s.name}</span><span className="muted small">{s.title}{s.employment_status === 'probation' ? ' · probation' : s.employment_status === 'onboarding' ? ' · joining' : ''}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        <aside className="card decides" ref={decidesRef}>
          <div className="muted small">What this role decides</div>
          <h3 className="big">{d.title}</h3>
          <ul>{d.points.map((p) => <li key={p}>{p}</li>)}</ul>
        </aside>
      </div>
    </div>
  );
}
