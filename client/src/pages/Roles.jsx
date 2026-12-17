import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { ErrorNote, Field, Loading } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

const NEW = '__new';

/** Tick boxes for the modules a role opens, grouped like the menu. */
function ModulePicker({ selected, onChange, disabled }) {
  const { catalogue } = useAuth();
  const groups = [...new Set(catalogue.map((m) => m.group))];
  const toggle = (key) => onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  return (
    <div className="access-box">
      {!disabled && <div className="access-mode">
        <span className="muted small">{selected.filter((k) => catalogue.some((m) => m.key === k)).length} of {catalogue.length} modules</span>
        <span className="access-tools">
          <button type="button" className="link" onClick={() => onChange(catalogue.map((m) => m.key))}>Select all</button>
          <button type="button" className="link" onClick={() => onChange([])}>Clear</button>
        </span>
      </div>}
      <div className="access-groups">
        {groups.map((g) => (
          <fieldset key={g} className="access-group" disabled={disabled}>
            <legend>{g}</legend>
            {catalogue.filter((m) => m.group === g).map((m) => (
              <label key={m.key} className="check"><input type="checkbox" checked={disabled || selected.includes(m.key)} onChange={() => toggle(m.key)} /> {m.label}</label>
            ))}
          </fieldset>
        ))}
      </div>
    </div>
  );
}

function RoleEditor({ role, roles, onSaved, onDeleted }) {
  const isNew = !role;
  const [form, setForm] = useState({ label: '', description: '', modules: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(role ? { label: role.label, description: role.description, modules: role.modules } : { label: '', description: '', modules: [] });
    setError(''); setSaved(false);
  }, [role?.key, role?.modules?.join()]);

  const run = async (fn) => {
    setError(''); setBusy(true); setSaved(false);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const body = { label: form.label, description: form.description, modules: form.modules };
      const res = isNew ? await api.post('/roles', body) : await api.put(`/roles/${role.key}`, body);
      setSaved(true);
      onSaved(res.key);
    });
  };
  const reset = () => run(async () => { const res = await api.put(`/roles/${role.key}`, { reset: true }); onSaved(res.key); });
  const remove = () => {
    if (!window.confirm(`Delete the role "${role.label}"?`)) return;
    run(async () => { await api.del(`/roles/${role.key}`); onDeleted(); });
  };

  if (role?.super) {
    return (
      <section className="card stack">
        <div className="role-head"><h3>{role.label}</h3><span className="tag">Full access</span></div>
        <p className="muted">{role.description}</p>
        <p className="small">Owner and Admin can open every module, add staff and logins, manage roles and change settings. This cannot be limited, so the clinic always has someone who can manage the ERP.</p>
        <ModulePicker selected={[]} onChange={() => {}} disabled />
      </section>
    );
  }

  return (
    <form className="card stack" onSubmit={save}>
      <div className="role-head">
        <h3>{isNew ? 'New role' : `Edit role: ${role.label}`}</h3>
        {role?.system && <span className="tag">Built-in</span>}
        {role?.customised && <span className="tag tag-gold">Changed</span>}
      </div>
      <div className="form-grid">
        <Field label="Role name *"><input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required maxLength={40} placeholder="e.g. Senior therapist, Telecaller, Branch manager" autoFocus={isNew} /></Field>
        <Field label="What this role does"><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={120} placeholder="Short note for the admin" /></Field>
        {isNew && (
          <Field label="Start from">
            <Select defaultValue="" onChange={(e) => setForm({ ...form, modules: roles.find((r) => r.key === e.target.value)?.modules || [] })}>
              <option value="">Nothing ticked</option>
              {roles.filter((r) => !r.super).map((r) => <option key={r.key} value={r.key}>Same modules as {r.label}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <div>
        <div className="strong">Modules this role can open</div>
        <div className="muted small">Everyone also gets the Dashboard, their own check-in, attendance and leave. You can still give one person extra modules in Staff &amp; logins.</div>
      </div>
      <ModulePicker selected={form.modules} onChange={(modules) => setForm({ ...form, modules })} />
      {role?.system && !role.customised && <div className="muted small">This built-in role is using its default modules.</div>}
      <ErrorNote error={error} />
      <div className="form-actions">
        {saved && <span className="good-text small"><Icon name="check" size={14} /> Saved</span>}
        {role?.system && role.customised && <button type="button" className="btn" onClick={reset} disabled={busy}>Back to default</button>}
        {role && !role.system && <button type="button" className="btn btn-danger" onClick={remove} disabled={busy || role.users > 0}
          title={role.users ? 'Move its staff to another role first' : ''}>Delete role</button>}
        <button className="btn btn-primary" disabled={busy}>{isNew ? 'Create role' : 'Save changes'}</button>
      </div>
    </form>
  );
}

/** Roles & access (owner / admin): create roles and choose which modules each one opens. */
export default function Roles() {
  const { refreshCatalogue } = useAuth();
  const list = useApi('/roles');
  const [sel, setSel] = useState(null);
  const [jump, setJump] = useState(0);
  const editorRef = useRef(null);
  const listRef = useRef(null);

  // On phones the editor sits under the list: bring it into view when a role (or New role) is picked.
  useEffect(() => {
    if (!jump || !editorRef.current || !listRef.current) return;
    const stacked = editorRef.current.getBoundingClientRect().top >= listRef.current.getBoundingClientRect().bottom - 1;
    if (stacked) editorRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [jump]);
  const pick = (key) => { setSel(key); setJump((n) => n + 1); };

  if (!list.data) return <><ErrorNote error={list.error} /><Loading /></>;
  const roles = list.data;
  const current = sel === NEW ? null : roles.find((r) => r.key === sel) || roles.find((r) => !r.super) || roles[0];
  const after = async (key) => { await list.reload(); refreshCatalogue(); setSel(key ?? null); };

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted small grow">A role is a set of modules. Give each staff member a role in <Link to="/users" className="link">Staff &amp; logins</Link>; changes here apply to everyone with that role at their next page load.</p>
        <button className="btn btn-primary" onClick={() => pick(NEW)}><Icon name="plus" size={18} /> New role</button>
      </div>
      <div className="roles-layout">
        <div className="card flush roles-list" ref={listRef}>
          {roles.map((r) => (
            <button key={r.key} type="button" className={`role-row ${current?.key === r.key && sel !== NEW ? 'active' : ''}`} onClick={() => pick(r.key)}>
              <div className="role-row-main">
                <span className="strong">{r.label}</span>
                <span className="muted small">{r.super ? 'Full access' : `${r.modules.length} modules`} · {r.users} {r.users === 1 ? 'person' : 'people'}</span>
              </div>
              <span className="role-row-tags">
                {r.super ? <span className="tag">Full</span> : r.system ? <span className="tag">Built-in</span> : <span className="tag tag-gold">Custom</span>}
                {r.customised && <span className="tag tag-gold">Changed</span>}
              </span>
            </button>
          ))}
          {sel === NEW && <div className="role-row active"><span className="strong">New role…</span></div>}
        </div>
        <div ref={editorRef} className="roles-editor"><RoleEditor role={current} roles={roles} onSaved={after} onDeleted={() => after(null)} /></div>
      </div>
    </div>
  );
}
