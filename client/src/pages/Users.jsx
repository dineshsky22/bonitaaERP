import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { Link } from 'react-router-dom';
import { DEPT_LABEL, STATUS_LABEL, fmtDate, money0 } from '../format.js';
import { Badge, Empty, ErrorNote, Field, Loading, Modal, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

const BLANK = {
  name: '', title: '', department: 'clinical', reports_to: '', specialization: '', phone: '',
  joining_date: '', salary: '', employment_status: 'onboarding', shift_start: '09:45', shift_end: '20:00',
};

const SUPER_ROLES = ['owner', 'admin'];
/** The modules a role opens, as set on the Roles & access page. */
const roleDefaults = (roles, role) => roles.find((r) => r.key === role)?.modules || [];
const parseAccess = (raw) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v : null; } catch { return null; } };

/** Which modules this person can open: the role's default set, or a custom ticked list. */
function AccessPicker({ role, custom, access, onChange }) {
  const { catalogue, roles, roleLabel } = useAuth();
  if (SUPER_ROLES.includes(role)) {
    return <div className="access-box"><div className="strong">Full access</div><div className="muted small">{roleLabel(role)} can open every module, including Staff &amp; logins and Settings.</div></div>;
  }
  const defaults = roleDefaults(roles, role);
  const selected = custom ? access : defaults;
  const groups = [...new Set(catalogue.map((m) => m.group))];
  const toggle = (key) => onChange(true, selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  return (
    <div className="access-box">
      <div className="access-mode" role="radiogroup" aria-label="Access">
        <label className="check"><input type="radio" checked={!custom} onChange={() => onChange(false, null)} /> Same as role ({roleLabel(role)})</label>
        <label className="check"><input type="radio" checked={custom} onChange={() => onChange(true, defaults)} /> Custom: choose modules</label>
        {custom && <span className="access-tools">
          <button type="button" className="link" onClick={() => onChange(true, catalogue.map((m) => m.key))}>Select all</button>
          <button type="button" className="link" onClick={() => onChange(true, [])}>Clear</button>
        </span>}
        <span className="muted small access-count">{selected.length} of {catalogue.length} modules</span>
      </div>
      <div className="access-groups">
        {groups.map((g) => (
          <fieldset key={g} className="access-group" disabled={!custom}>
            <legend>{g}</legend>
            {catalogue.filter((m) => m.group === g).map((m) => (
              <label key={m.key} className="check"><input type="checkbox" checked={selected.includes(m.key)} onChange={() => toggle(m.key)} /> {m.label}</label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="muted small">Everyone also gets the Dashboard and their own attendance &amp; leave. Staff &amp; logins, Settings and delete actions stay with Owner / Admin.</div>
    </div>
  );
}

/** Staff details only. Who can sign in is handled separately in the Logins tab. */
function StaffForm({ u, all, onClose, onSaved }) {
  const { roleLabel } = useAuth();
  const clinic = useApi('/settings/clinic');
  const [form, setForm] = useState(u ? { ...BLANK, ...u, reports_to: u.reports_to ?? '' } : BLANK);
  const [doctor, setDoctor] = useState(u?.role === 'doctor');
  // New staff start with the clinic's opening hours as their shift.
  useEffect(() => {
    if (!u && clinic.data?.open_time) setForm((f) => ({ ...f, shift_start: clinic.data.open_time, shift_end: clinic.data.close_time || f.shift_end }));
  }, [clinic.data]);
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(Object.keys(BLANK).map((k) => [k, form[k] === '' ? null : form[k]]));
      body.name = form.name;
      if (!doctor) body.specialization = null;
      // Someone with a login has their role set in the Logins tab.
      if (!u?.can_login) body.role = doctor ? 'doctor' : u && u.role !== 'doctor' ? u.role : 'staff';
      onSaved(u ? await api.put(`/users/${u.id}`, body) : await api.post('/users', body));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={u ? `Edit ${u.name}` : 'Add staff member'} onClose={onClose} wide>
      <form className="form-grid form-grid-3" onSubmit={submit}>
        <Field label="Full name *"><input {...bind('name')} required autoFocus /></Field>
        <Field label="Phone"><input {...bind('phone')} inputMode="tel" /></Field>
        <Field label="Job title"><input {...bind('title')} placeholder="e.g. Therapist, Front desk" /></Field>
        <Field label="Department">
          <Select {...bind('department')}>{Object.entries(DEPT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Reports to">
          <Select {...bind('reports_to')}>
            <option value="">—</option>
            {all.filter((x) => x.id !== u?.id && x.active).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.title || roleLabel(x.role)})</option>)}
          </Select>
        </Field>
        <Field label="Monthly salary (₹)"><input type="number" min="0" {...bind('salary')} /></Field>
        <Field label="Joining date"><input type="date" {...bind('joining_date')} /></Field>
        <Field label="Employment status">
          <Select {...bind('employment_status')}>{['onboarding', 'probation', 'confirmed', 'exited'].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select>
        </Field>
        <Field label="Shift start"><input type="time" {...bind('shift_start')} /></Field>
        <Field label="Shift end"><input type="time" {...bind('shift_end')} /></Field>
        {doctor && <Field label="Specialization"><input {...bind('specialization')} /></Field>}
        {!u?.can_login && (
          <label className="check field-full"><input type="checkbox" checked={doctor} onChange={(e) => setDoctor(e.target.checked)} /> This person is a doctor (patients can be booked with them)</label>
        )}
        {!u && <div className="field-full small muted">New staff start as <b>Onboarding</b> with a document checklist in Hiring checklist. They cannot sign in. If someone needs to use the ERP, create a login for them in the <b>Logins</b> tab.</div>}
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

/** Login ID, password, role and access for one person who is already on the staff list. */
function LoginForm({ u, all, onClose, onSaved }) {
  const { user: me, roles, roleLabel } = useAuth();
  const [personId, setPersonId] = useState(u ? String(u.id) : '');
  const [form, setForm] = useState({ email: u?.email || '', password: '', role: u?.role || 'staff' });
  const [custom, setCustom] = useState(!!(u && parseAccess(u.access)));
  const [access, setAccess] = useState((u && parseAccess(u.access)) || []);
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const person = all.find((x) => String(x.id) === personId);
  const pick = (e) => {
    const p = all.find((x) => String(x.id) === e.target.value);
    setPersonId(e.target.value);
    setForm((f) => ({ ...f, email: p?.email || '', role: p?.role || 'staff' }));
  };
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!person) return setError('Choose a staff member');
    try {
      const body = { email: form.email, role: form.role, can_login: true };
      if (form.password) body.password = form.password;
      if (person.id !== me.id) body.access = custom && !SUPER_ROLES.includes(form.role) ? access : null;
      onSaved(await api.put(`/users/${person.id}`, body));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={u ? `Login for ${u.name}` : 'Create login'} onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        {!u && (
          <Field label="Staff member *" hint="Not in the list? Add them in the Staff tab first.">
            <Select value={personId} onChange={pick} required autoFocus>
              <option value="">Select staff member</option>
              {all.filter((x) => x.active && !x.can_login).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.title || roleLabel(x.role)})</option>)}
            </Select>
          </Field>
        )}
        <Field label="Role *">
          <Select {...bind('role')} disabled={u?.id === me.id}>
            {roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            {!roles.some((r) => r.key === form.role) && <option value={form.role}>{roleLabel(form.role)}</option>}
          </Select>
        </Field>
        <Field label="Login ID *"><input {...bind('email')} required autoCapitalize="none" spellCheck={false} autoComplete="off" /></Field>
        <Field label={u ? 'New password (blank = keep)' : 'Password *'}>
          <input type="password" {...bind('password')} minLength={6} required={!u} autoComplete="new-password" />
        </Field>
        {person?.role === 'doctor' && form.role !== 'doctor' && (
          <div className="field-full alert-warn small">{person.name} is a doctor. With a different role they will no longer appear in the doctor list for appointments.</div>
        )}
        <div className="field field-full">
          <span>Access: what they can open</span>
          {u?.id === me.id
            ? <div className="access-box muted small">This is your own account, so its access cannot be limited here.</div>
            : <AccessPicker role={form.role} custom={custom} access={access} onChange={(c, list) => { setCustom(c); if (list) setAccess(list); }} />}
        </div>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">{u ? 'Save' : 'Create login'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Users() {
  const { user: me, roleLabel } = useAuth();
  const list = useApi('/users');
  const [tab, setTab] = useState('staff');
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { kind: 'staff' | 'login', u }
  const [q, setQ] = useState('');

  const save = async (u, patch) => {
    setError('');
    try { await api.put(`/users/${u.id}`, patch); list.reload(); } catch (e) { setError(e.message); }
  };
  const removeLogin = (u) => {
    if (confirm(`Remove the login of ${u.name}? They stay on the staff list but cannot sign in any more.`)) save(u, { can_login: false });
  };
  if (!list.data) return list.error ? <ErrorNote error={list.error} /> : <Loading />;
  const byId = Object.fromEntries(list.data.map((u) => [u.id, u]));
  const found = list.data.filter((u) => !q || `${u.name} ${u.email || ''} ${u.title || ''}`.toLowerCase().includes(q.toLowerCase()));
  const logins = found.filter((u) => u.can_login && u.active);
  const staffTab = tab === 'staff';

  return (
    <div className="stack">
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'staff', label: 'Staff', count: list.data.filter((u) => u.active).length },
        { value: 'logins', label: 'Logins', count: list.data.filter((u) => u.can_login && u.active).length },
      ]} />
      <div className="toolbar">
        <div className="search"><Icon name="search" size={18} /><input placeholder={staffTab ? 'Search staff' : 'Search logins'} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {!staffTab && <Link to="/roles" className="btn"><Icon name="shield" size={18} /> Roles &amp; access</Link>}
        {staffTab
          ? <button className="btn btn-primary" onClick={() => setModal({ kind: 'staff' })}><Icon name="plus" size={18} /> Add staff</button>
          : <button className="btn btn-primary" onClick={() => setModal({ kind: 'login' })}><Icon name="plus" size={18} /> Create login</button>}
      </div>
      <p className="muted small" style={{ margin: 0 }}>{staffTab
        ? 'Everyone who works at the clinic. Staff do not need a login.'
        : 'Only the people who use the ERP. Each login has its own role and access.'}</p>
      <ErrorNote error={error || list.error} />
      <div className="card flush">
        {staffTab ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Phone</th><th>Department</th><th>Reports to</th><th>Status</th><th>Joined</th><th className="num">Salary</th><th>Login</th><th className="right">Actions</th></tr></thead>
              <tbody>
                {found.map((u) => (
                  <tr key={u.id} className={u.active ? '' : 'dim'}>
                    <td><div className="strong">{u.name}</div><div className="muted small">{[u.title || u.specialization, u.employee_code].filter(Boolean).join(' · ')}</div></td>
                    <td className="small nowrap">{u.phone || '—'}</td>
                    <td className="small">{DEPT_LABEL[u.department] || '—'}</td>
                    <td className="small">{byId[u.reports_to]?.name || '—'}</td>
                    <td>{u.active ? <Badge status={u.employment_status} /> : <span className="muted small">Inactive</span>}</td>
                    <td className="nowrap small">{fmtDate(u.joining_date)}</td>
                    <td className="num">{u.salary ? money0(u.salary) : '—'}</td>
                    <td className="small nowrap">{u.can_login && u.active ? roleLabel(u.role) : <span className="muted">No login</span>}</td>
                    <td className="right"><div className="actions nowrap-row">
                      <button className="btn btn-sm" onClick={() => setModal({ kind: 'staff', u })}>Edit</button>
                      {u.id !== me.id && <button className="btn btn-sm" onClick={() => save(u, { active: !u.active })}>{u.active ? 'Deactivate' : 'Activate'}</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : logins.length === 0 ? <Empty>No logins found.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Login ID</th><th>Role</th><th>Access</th><th className="right">Actions</th></tr></thead>
              <tbody>
                {logins.map((u) => (
                  <tr key={u.id}>
                    <td><div className="strong">{u.name}</div><div className="muted small">{u.title}</div></td>
                    <td className="small">{u.email}</td>
                    <td><span className={`role role-${u.role}`}>{roleLabel(u.role)}</span></td>
                    <td className="small nowrap">{SUPER_ROLES.includes(u.role) ? 'Full' : parseAccess(u.access) ? <span className="strong">Custom · {parseAccess(u.access).length} modules</span> : <span className="muted">Role default</span>}</td>
                    <td className="right"><div className="actions nowrap-row">
                      <button className="btn btn-sm" onClick={() => setModal({ kind: 'login', u })}>Edit</button>
                      {u.id !== me.id && <button className="btn btn-sm btn-danger-text" onClick={() => removeLogin(u)}>Remove login</button>}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {modal?.kind === 'staff' && <StaffForm u={modal.u} all={list.data} onClose={() => setModal(null)} onSaved={list.reload} />}
      {modal?.kind === 'login' && <LoginForm u={modal.u} all={list.data} onClose={() => setModal(null)} onSaved={list.reload} />}
    </div>
  );
}
