import { useState } from 'react';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtShort, SOURCE_LABEL, todayStr } from '../format.js';
import { ErrorNote, Field, Loading, Modal, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import LeadDrawer from './LeadDrawer.jsx';
import Select from '../components/Select.jsx';

const COLUMNS = [
  ['new', 'New'], ['contacted', 'Contacted'], ['visited', 'Visited'], ['converted', 'Converted'], ['lost', 'Lost'],
];

export function NewLeadForm({ onClose, onSaved, defaults = {} }) {
  const staff = useApi('/users/directory');
  const [form, setForm] = useState({ name: '', phone: '', source: 'instagram', interest: '', assigned_to: '', notes: '', ...defaults });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try { onSaved(await api.post('/leads', form)); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="New lead" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Name *"><input {...bind('name')} required autoFocus /></Field>
        <Field label="Phone *"><input {...bind('phone')} required inputMode="tel" /></Field>
        <Field label="Source *">
          <Select {...bind('source')}>
            <optgroup label="Digital → leads">{['instagram', 'facebook', 'google', 'website', 'ivr_call'].map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</optgroup>
            <optgroup label="Offline → visibility">{['walk_in', 'referral', 'camp', 'hoarding'].map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</optgroup>
          </Select>
        </Field>
        <Field label="Interested in"><input {...bind('interest')} placeholder="e.g. PRP, HydraFacial" /></Field>
        <Field label="Assign to">
          <Select {...bind('assigned_to')}>
            <option value="">Me</option>
            {staff.data?.filter((u) => ['sales', 'receptionist', 'manager'].includes(u.role)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </Field>
        <Field label="First follow-up"><input type="date" {...bind('next_follow_up')} min={todayStr()} /></Field>
        <Field label="Notes" full><input {...bind('notes')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save lead</button></div>
      </form>
    </Modal>
  );
}

export default function Leads() {
  const [q, setQ] = useState('');
  const [source, setSource] = useState('');
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [error, setError] = useState('');
  const leads = useApi(`/leads${qs({ q, source })}`);
  const t = todayStr();

  const drop = async (status) => {
    const lead = leads.data.find((l) => l.id === dragId);
    setDragId(null);
    if (!lead || lead.status === status) return;
    if (status === 'lost' || status === 'converted') { setOpen(lead.id); return; } // need a reason / convert flow
    setError('');
    try { await api.put(`/leads/${lead.id}`, { status }); leads.reload(); } catch (e) { setError(e.message); }
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="row-gap wrap">
          <div className="search"><Icon name="search" size={18} /><input placeholder="Search name, phone, interest" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={source} onChange={(e) => setSource(e.target.value)} style={{ width: 'auto' }}>
            <option value="">All sources</option>
            {Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> New lead</button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Drag a card to move it along: new → contacted → visited → converted / lost. Click a card to log calls and follow-ups.</p>
      <ErrorNote error={error || leads.error} />
      {!leads.data ? <Loading /> : (
        <div className="kanban">
          {COLUMNS.map(([status, label]) => {
            const items = leads.data.filter((l) => l.status === status);
            return (
              <div key={status} className={`kcol kcol-${status}`} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(status)}>
                <div className="kcol-head"><span className="strong">{label}</span><span className="tab-count">{items.length}</span></div>
                <div className="kcol-body">
                  {items.map((l) => {
                    const overdue = l.next_follow_up && l.next_follow_up < t && !['converted', 'lost'].includes(l.status);
                    return (
                      <button key={l.id} className="kcard" draggable onDragStart={() => setDragId(l.id)} onClick={() => setOpen(l.id)}>
                        <div className="row-gap" style={{ justifyContent: 'space-between' }}>
                          <span className="strong">{l.name}</span>
                          <span className={`chip-static ${l.source === 'walk_in' ? 'chip-gold' : ''}`}>{SOURCE_LABEL[l.source]}</span>
                        </div>
                        {l.interest && <div className="small">{l.interest}</div>}
                        <div className="muted small">
                          {l.assigned_name || 'Unassigned'}
                          {l.next_follow_up && !['converted', 'lost'].includes(l.status) && <> · <span className={`nowrap ${overdue ? 'crit-text strong' : ''}`}>follow-up {fmtShort(l.next_follow_up)}</span></>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {open && <LeadDrawer id={open} onClose={() => setOpen(null)} onChanged={leads.reload} />}
      {adding && <NewLeadForm onClose={() => setAdding(false)} onSaved={() => leads.reload()} />}
    </div>
  );
}
