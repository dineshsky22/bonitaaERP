import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtTime } from '../format.js';
import Icon from './Icon.jsx';
import { GEO_LABEL, fmtDist, getCoords } from '../geo.js';
import { postToApp } from '../inApp.js';

/** module: key from the module list; 'super' = owner/admin only; none = everyone. */
export const NAV = [
  { group: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
    { to: '/assistant', label: 'Bonitaa AI', icon: 'sparkle', module: 'assistant' },
    { to: '/alerts', label: 'Owner alerts', icon: 'bell', module: 'alerts' },
    { to: '/cctv', label: 'CCTV & AI monitor', icon: 'cctv', module: 'cctv' },
  ] },
  { group: 'Front desk', items: [
    { to: '/walk-ins', label: 'Walk-ins', icon: 'walk', module: 'walkins' },
    { to: '/leads', label: 'Leads (CRM)', icon: 'funnel', module: 'leads' },
    { to: '/calls', label: 'Calls & IVR', icon: 'phone', module: 'calls' },
    { to: '/appointments', label: 'Appointments', icon: 'calendar', module: 'appointments' },
    { to: '/patients', label: 'Patients', icon: 'patients', module: 'patients' },
  ] },
  { group: 'Clinic operations', items: [
    { to: '/doctors', label: 'Doctors', icon: 'doctor', module: 'doctors', end: true },
    { to: '/doctors/schedule', label: 'Doctor schedule', icon: 'calendar', module: 'doctors' },
    { to: '/doctors/performance', label: 'Doctor performance', icon: 'mic', module: 'doctor_performance' },
    { to: '/machines', label: 'Machine usage', icon: 'machine', module: 'machines' },
    { to: '/inventory', label: 'Inventory & barcodes', icon: 'barcode', module: 'inventory' },
    { to: '/services', label: 'Services', icon: 'services', module: 'services' },
    { to: '/sops', label: 'SOPs & checklists', icon: 'sop', module: 'sops' },
  ] },
  { group: 'Admin & finance', items: [
    { to: '/billing', label: 'Billing', icon: 'billing', module: 'billing' },
    { to: '/expenses', label: 'Expenses', icon: 'wallet', module: 'expenses' },
    { to: '/reports/projections', label: 'Revenue projections', icon: 'trend', module: 'projections' },
    { to: '/tasks', label: 'Tasks & time', icon: 'task', module: 'tasks' },
    { to: '/hr/attendance', label: 'Attendance & leave', icon: 'clock' },
    { to: '/hr/payroll', label: 'Payroll', icon: 'payroll', module: 'payroll' },
    { to: '/hr/hiring', label: 'Hiring checklist', icon: 'badge', module: 'hiring' },
    { to: '/hr/probation', label: 'Probation', icon: 'users', module: 'probation' },
  ] },
  { group: 'Company', items: [
    { to: '/org-chart', label: 'Org chart', icon: 'org', module: 'org' },
    { to: '/module-map', label: 'ERP module map', icon: 'map', module: 'org' },
    { to: '/users', label: 'Staff & logins', icon: 'users', module: 'super' },
    { to: '/roles', label: 'Roles & access', icon: 'shield', module: 'super' },
    { to: '/settings', label: 'Settings', icon: 'settings', module: 'super' },
  ] },
];

/** Check in / out with the phone's GPS. The server compares the position with the clinic geofence (Settings → GPS check-in). */
function CheckInButton() {
  const { data, reload } = useApi('/hr/attendance/me');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const rec = data?.today;
  const act = async (what) => {
    setErr(''); setBusy('Getting location…');
    const coords = await getCoords();
    setBusy(what === 'check-in' ? 'Checking in…' : 'Checking out…');
    try { await api.post(`/hr/attendance/${what}`, { coords }); reload(); } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  if (!data) return null;
  const tag = (status, dist) => status && <span className={`geo-tag geo-${status}`} title={dist != null ? `${fmtDist(dist)} from the clinic` : 'Location was not shared'}><Icon name="pin" size={13} />{GEO_LABEL[status]}</span>;
  let body;
  if (busy) body = <span className="muted small nowrap">{busy}</span>;
  else if (!rec) body = <button className="btn btn-sm btn-gold" onClick={() => act('check-in')}><Icon name="pin" size={15} /> Check in</button>;
  else if (!rec.check_out) {
    body = (
      <span className="row-gap small">
        <span className="muted nowrap">In since {fmtTime(rec.check_in)}</span>{tag(rec.geo_status, rec.distance_m)}
        <button className="btn btn-sm" onClick={() => act('check-out')}>Check out</button>
      </span>
    );
  } else body = <span className="muted small nowrap">Day done · {fmtTime(rec.check_in)}–{fmtTime(rec.check_out)}</span>;
  return <span className="checkin">{body}{err && <span className="checkin-err" role="alert">{err}</span>}</span>;
}

function AlertBell() {
  const { data } = useApi('/alerts/count', { interval: 30000 });
  const n = data?.unread || 0;
  return (
    <Link to="/alerts" className="icon-btn bell" aria-label={`${n} unread alerts`} title="Owner alerts">
      <Icon name="bell" />
      {n > 0 && <span className={`bell-dot ${data?.high ? 'bell-high' : ''}`}>{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}

export default function Layout() {
  const { user, logout, has, isSuper, roleLabel } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((n) => !n.module || (n.module === 'super' ? isSuper : has(n.module))) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const current = all.filter((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  const title = current?.label || 'Bonitaa ERP';
  useEffect(() => { postToApp({ type: 'title', title, path: location.pathname }); }, [title, location.pathname]);

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/brand/bonitaa-logo.svg" alt="Bonitaa Skin & Hair Care" />
          <span className="brand-erp">ERP</span>
        </div>
        <nav>
          {groups.map((g) => (
            <div key={g.group} className="nav-group">
              <div className="nav-group-label">{g.group}</div>
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)} className="nav-link">
                  <Icon name={n.icon} size={18} />
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{user.name.replace(/^Dr\.\s*/, '').charAt(0)}</div>
          <div className="who">
            <div className="who-name">{user.name}</div>
            <div className="who-role">{user.title || roleLabel(user.role)}</div>
          </div>
          <button className="icon-btn" title="Log out" onClick={logout}><Icon name="logout" /></button>
        </div>
      </aside>
      <div className="backdrop" onClick={() => setOpen(false)} />
      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <div className="topbar-title"><h1>{current?.label || 'Bonitaa ERP'}</h1></div>
          <div className="topbar-right">
            <span className="topbar-date"><Icon name="calendar" size={16} />{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
            {user.role !== 'owner' && <CheckInButton />}
            {has('alerts') && <AlertBell />}
          </div>
        </header>
        <div className="content page-in" key={location.pathname.split("/").slice(0, 2).join("/")}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
