import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { WEEKDAYS } from '../format.js';
import { ErrorNote, Field, Loading, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { getCoords } from '../geo.js';
import { useAuth } from '../auth.jsx';

/** Whole areas of the ERP that can be switched on or off. The code stays; switched-off areas are hidden everywhere. */
function Areas({ features, onSaved }) {
  const { refreshCatalogue } = useAuth();
  const [error, setError] = useState('');
  const set = async (k, v) => {
    setError('');
    try { onSaved(await api.put('/settings/features', { [k]: v })); refreshCatalogue(); } catch (err) { setError(err.message); }
  };
  return (
    <section className="card stack-sm">
      <h3>ERP areas</h3>
      <label className="check"><input type="checkbox" checked={!!features.crm} onChange={(e) => set('crm', e.target.checked)} /> <span><b>CRM: walk-ins, leads, calls &amp; IVR</b><br /><span className="muted small">Off: Bonitaa uses its separate CRM. Menus, dashboard cards, alerts, Claude reports and the API for these pages are hidden. Turn on to use the built-in CRM pages again; no data is deleted.</span></span></label>
      <ErrorNote error={error} />
    </section>
  );
}

/** Live GPS tracking while checked in from the app: when lost GPS turns into leave. */
function LiveTracking() {
  const cfg = useApi('/hr/tracking');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (cfg.data) setForm(cfg.data); }, [cfg.data]);
  if (!form) return <Loading />;
  const num = (k) => ({ type: 'number', value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  const save = async (e) => {
    e.preventDefault(); setError(''); setMsg('');
    try { setForm(await api.put('/hr/tracking', form)); setMsg('Saved.'); } catch (err) { setError(err.message); }
  };
  return (
    <form className="card form-grid" onSubmit={save}>
      <div className="field-full">
        <h3 style={{ margin: 0 }}>Live GPS while checked in</h3>
        <p className="muted small" style={{ margin: '4px 0 0' }}>After checking in from the Android app, the phone sends its location every few minutes until check-out. Time with GPS off, no signal or outside the clinic counts as GPS lost. Check-ins from a desk computer are not tracked.</p>
      </div>
      <label className="check field-full"><input type="checkbox" checked={!!form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Track staff live after they check in from the app</label>
      <Field label="Send location every (minutes)"><input {...num('ping_every_min')} min="1" max="30" /></Field>
      <Field label="Ignore gaps shorter than (minutes)" hint="Lifts, basement rooms and weak signal cause short gaps."><input {...num('grace_min')} min="2" max="60" /></Field>
      <Field label="GPS lost limit per day (minutes)"><input {...num('leave_after_min')} min="5" max="480" /></Field>
      <Field label="When the limit is crossed">
        <select value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
          <option value="leave">Mark the day as leave (loss of pay) and alert the owner</option>
          <option value="flag">Only alert the owner</option>
        </select>
      </Field>
      <label className="check field-full"><input type="checkbox" checked={!!form.demo} onChange={(e) => setForm({ ...form, demo: e.target.checked })} /> Demo data: fill today's check-ins and GPS pings for the demo (turn off at go-live)</label>
      <div className="field-full"><ErrorNote error={error} />{msg && <span className="good-text small">{msg}</span>}</div>
      <div className="form-actions field-full"><button className="btn btn-primary">Save tracking settings</button></div>
    </form>
  );
}

/** Clinic geofence for GPS check-in / check-out. */
function GpsCheckIn() {
  const fence = useApi('/hr/geofence');
  const staff = useApi('/users/directory');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  useEffect(() => { if (fence.data) setForm(fence.data); }, [fence.data]);
  if (!form) return <Loading />;
  const here = async () => {
    setLocating(true); setError(''); setMsg('');
    const c = await getCoords(12000);
    setLocating(false);
    if (!c) return setError("Could not read this device's location. Allow location access in the browser, or type the latitude and longitude.");
    setForm({ ...form, lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) });
    setMsg(`Location filled from this device (accuracy about ${c.accuracy} m). Click Save to keep it.`);
  };
  const toggle = (id) => setForm({ ...form, exempt: form.exempt.includes(id) ? form.exempt.filter((x) => x !== id) : [...form.exempt, id] });
  const save = async (e) => {
    e.preventDefault(); setError(''); setMsg('');
    try { setForm(await api.put('/hr/geofence', form)); setMsg('Saved.'); } catch (err) { setError(err.message); }
  };
  const num = (k) => ({ type: 'number', step: 'any', value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) });
  return (
    <form className="card form-grid" onSubmit={save}>
      <div className="field-full">
        <h3 style={{ margin: 0 }}>Clinic location for GPS check-in</h3>
        <p className="muted small" style={{ margin: '4px 0 0' }}>Staff check in and out from their phone. The ERP records how far they are from the clinic. Use this page while standing inside the clinic to set its location in one click.</p>
      </div>
      <Field label="Latitude"><input {...num('lat')} required /></Field>
      <Field label="Longitude"><input {...num('lng')} required /></Field>
      <div className="field-full row-gap wrap">
        <button type="button" className="btn btn-sm" onClick={here} disabled={locating}><Icon name="locate" size={16} /> {locating ? 'Reading location…' : "Use this device's current location"}</button>
        <a className="link small" href={`https://www.google.com/maps?q=${form.lat},${form.lng}`} target="_blank" rel="noreferrer">Check on Google Maps ↗</a>
      </div>
      <Field label="Allowed radius (metres)" hint="100 m covers the clinic and its entrance. GPS on phones is usually accurate to 10–30 m."><input {...num('radius_m')} min="20" max="5000" required /></Field>
      <Field label="When someone is outside">
        <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
          <option value="flag">Allow, but flag it and alert the owner</option>
          <option value="block">Block the check-in / check-out</option>
        </select>
      </Field>
      <div className="field field-full">
        <span>Field staff: can check in from anywhere (location is still recorded)</span>
        <div className="access-groups">
          {(staff.data || []).filter((u) => !['owner', 'admin'].includes(u.role)).map((u) => (
            <label key={u.id} className="check small"><input type="checkbox" checked={form.exempt.includes(u.id)} onChange={() => toggle(u.id)} /> {u.name}</label>
          ))}
        </div>
      </div>
      <div className="field-full"><ErrorNote error={error} />{msg && <span className="good-text small">{msg}</span>}</div>
      <div className="form-actions field-full"><button className="btn btn-primary">Save GPS settings</button></div>
    </form>
  );
}

function Clinic({ clinic, onSaved }) {
  const [form, setForm] = useState(clinic);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const save = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    try { onSaved(await api.put('/settings/clinic', form)); setMsg('Saved.'); } catch (err) { setError(err.message); }
  };
  return (
    <form className="card form-grid" onSubmit={save}>
      <Field label="Clinic name"><input {...bind('name')} /></Field>
      <Field label="Branch"><input {...bind('branch')} /></Field>
      <Field label="Address" full><input {...bind('address')} /></Field>
      <Field label="Phone"><input {...bind('phone')} /></Field>
      <Field label="Email"><input {...bind('email')} /></Field>
      <Field label="GSTIN" hint="Printed on tax invoices, e.g. 33ABCDE1234F1Z5"><input {...bind('gstin')} maxLength={15} /></Field>
      <Field label="Hours (printed)"><input {...bind('hours')} /></Field>
      <Field label="Opens at" hint="Default shift start for new staff"><input type="time" {...bind('open_time')} /></Field>
      <Field label="Closes at" hint="Default shift end for new staff"><input type="time" {...bind('close_time')} /></Field>
      <div className="field-full"><ErrorNote error={error} />{msg && <span className="good-text small">{msg}</span>}</div>
      <div className="form-actions field-full"><button className="btn btn-primary">Save clinic details</button></div>
    </form>
  );
}

function BillingGst({ billing, projection, gstin, onSaved }) {
  const [form, setForm] = useState(billing);
  const [demoHistory, setDemoHistory] = useState(!!projection?.demo_history);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const flag = (k) => ({ type: 'checkbox', checked: !!form[k], onChange: (e) => setForm({ ...form, [k]: e.target.checked }) });
  const save = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    try {
      const b = await api.put('/settings/billing', form);
      const p = await api.put('/reports/projection-settings', { demo_history: demoHistory });
      onSaved(b, p);
      setMsg('Saved. New invoices use these settings.');
    } catch (err) { setError(err.message); }
  };
  return (
    <form className="card stack" onSubmit={save}>
      <h3>GST</h3>
      {!gstin && form.gst_enabled && <div className="alert-warn small">Add the clinic's GSTIN in the <b>Clinic</b> tab so it prints on tax invoices.</div>}
      <div className="form-grid">
        <label className="check field-full"><input {...flag('gst_enabled')} /> Charge GST on invoices (rate and HSN/SAC code are set on each service and product)</label>
        <label className="check field-full"><input {...flag('prices_include_gst')} /> Prices already include GST (take GST out of the price instead of adding it on top)</label>
        <Field label="Clinic's GST state"><input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} /></Field>
        <Field label="State code" hint="First 2 digits of the GSTIN. Patients with a GSTIN from another state are billed IGST."><input value={form.state_code} maxLength={2} onChange={(e) => setForm({ ...form, state_code: e.target.value })} /></Field>
      </div>
      <p className="small muted">Default rates set for the demo: consultations 0% (SAC 999312), treatments 18% (SAC 999722), medicines 5% (HSN 3004), products and consumables 18%. Confirm the final rates with the clinic's CA.</p>
      <h3>Barcode billing</h3>
      <div className="form-grid">
        <label className="check field-full"><input {...flag('require_scan')} /> Medicines and products can only be billed by scanning their barcode</label>
        <label className="check field-full"><input {...flag('demo_scanner')} /> Show the on-screen demo scanner (turn off once real scanners are in use)</label>
      </div>
      <p className="small muted">Works with any USB or Bluetooth barcode scanner (no setup: plug in and scan) and with the phone camera in the Android app.</p>
      <h3>Revenue projections</h3>
      <label className="check"><input type="checkbox" checked={demoHistory} onChange={(e) => setDemoHistory(e.target.checked)} /> Fill months before the ERP started with demo figures (turn off once there are 12 months of real billing)</label>
      <ErrorNote error={error} />{msg && <span className="good-text small">{msg}</span>}
      <div className="form-actions"><button className="btn btn-primary">Save billing settings</button></div>
    </form>
  );
}

function HrRules() {
  const rules = useApi('/hr/rules');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (rules.data) setForm(rules.data); }, [rules.data]);
  if (!form) return <Loading />;
  const num = (k) => ({ type: 'number', value: form[k], onChange: (e) => setForm({ ...form, [k]: Number(e.target.value) }) });
  const save = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    try { setForm(await api.put('/hr/rules', form)); setMsg('Saved. Payroll uses the new rules right away.'); } catch (err) { setError(err.message); }
  };
  return (
    <form className="card stack" onSubmit={save}>
      {!form.rules_confirmed && <div className="alert-warn small"><b>To confirm with Nitin:</b> our reading of “LOP → 1x, no LOP → 2x” is below. Tick “Rules confirmed” once he agrees.</div>}
      <div className="form-grid">
        <Field label="Probation (days)"><input {...num('probation_days')} min="1" /></Field>
        <Field label="Pay-hold during probation (%)" hint="Released in the month of confirmation"><input {...num('pay_hold_percent')} min="0" max="100" /></Field>
        <Field label="LOP applied → deduct × day’s pay"><input {...num('lop_multiplier_applied')} step="0.5" min="0" /></Field>
        <Field label="Absent without applying → deduct × day’s pay"><input {...num('lop_multiplier_unapplied')} step="0.5" min="0" /></Field>
        <Field label="Shift hours"><input {...num('shift_hours')} min="1" /></Field>
        <Field label="Late grace (minutes)"><input {...num('grace_minutes')} min="0" /></Field>
        <Field label="OT counted after (extra minutes)"><input {...num('ot_min_minutes')} min="0" /></Field>
        <Field label="OT rate (× hourly)"><input {...num('ot_rate_multiplier')} step="0.25" min="1" /></Field>
        <Field label="Casual leave / year"><input type="number" value={form.leave_quota.casual} onChange={(e) => setForm({ ...form, leave_quota: { ...form.leave_quota, casual: Number(e.target.value) } })} /></Field>
        <Field label="Sick leave / year"><input type="number" value={form.leave_quota.sick} onChange={(e) => setForm({ ...form, leave_quota: { ...form.leave_quota, sick: Number(e.target.value) } })} /></Field>
        <Field label="Weekly off" full>
          <div className="row-gap wrap">
            {WEEKDAYS.map((d, i) => (
              <label key={d} className="check"><input type="checkbox" checked={form.weekly_off.includes(i)}
                onChange={(e) => setForm({ ...form, weekly_off: e.target.checked ? [...form.weekly_off, i] : form.weekly_off.filter((x) => x !== i) })} /> {d}</label>
            ))}
          </div>
        </Field>
        <label className="check field-full"><input type="checkbox" checked={!!form.rules_confirmed} onChange={(e) => setForm({ ...form, rules_confirmed: e.target.checked })} /> Rules confirmed with Nitin</label>
      </div>
      <ErrorNote error={error} />{msg && <span className="good-text small">{msg}</span>}
      <div className="form-actions"><button className="btn btn-primary">Save HR rules</button></div>
    </form>
  );
}

function Integrations({ settings, onKey }) {
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const rotate = async () => {
    if (!window.confirm('Create a new key? CCTV, IVR and SOP connections using the old key will stop until updated.')) return;
    setError('');
    try { onKey((await api.post('/settings/integration-key/rotate')).integration_key); } catch (e) { setError(e.message); }
  };
  const a = settings.assistant;
  return (
    <div className="stack">
      <section className="card stack-sm">
        <h3>Claude assistant</h3>
        <div className="small">Model: <code className="code">{a.model}</code></div>
        <div className="small">Status: {a.configured ? <span className="good-text">connected (API key in server environment)</span> : <span className="warn-text">{a.credentials}</span>}</div>
        <div className="small muted">To connect on the server machine: run <code className="code">ant auth login</code> (or set <code className="code">ANTHROPIC_API_KEY</code>), then restart the server. Questions and the business figures needed to answer them are sent to Anthropic.</div>
      </section>
      <section className="card stack-sm">
        <h3>Integration key</h3>
        <p className="small muted">CCTV/AI box, IVR provider and SOP sync send data with this key in the <code className="code">x-api-key</code> header.</p>
        <div className="row-gap wrap">
          <code className="code key">{show ? settings.integration_key : '•'.repeat(24)}</code>
          <button className="btn btn-sm" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
          <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(settings.integration_key)}>Copy</button>
          <button className="btn btn-sm btn-danger-text" onClick={rotate}>Rotate</button>
        </div>
        <ErrorNote error={error} />
        <table className="table compact-table">
          <thead><tr><th>Source</th><th>Endpoint</th></tr></thead>
          <tbody>
            <tr><td>CCTV AI events</td><td><code className="code">POST /api/integrations/cctv/events</code></td></tr>
            <tr><td>IVR / telephony calls</td><td><code className="code">POST /api/integrations/ivr/calls</code></td></tr>
            <tr><td>SOP sync</td><td><code className="code">POST /api/integrations/sops</code></td></tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}

export default function Settings() {
  const s = useApi('/settings');
  const [tab, setTab] = useState('clinic');
  if (!s.data) return <Loading />;
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'clinic', label: 'Clinic' }, { value: 'billing', label: 'Billing & GST' }, { value: 'hr', label: 'HR rules' }, { value: 'gps', label: 'GPS check-in' }, { value: 'int', label: 'Claude & integrations' }]} />
      {tab === 'clinic' && <div className="stack">
        <Clinic clinic={s.data.clinic} onSaved={(c) => s.setData({ ...s.data, clinic: c })} />
        <Areas features={s.data.features} onSaved={(f) => s.setData({ ...s.data, features: f })} />
      </div>}
      {tab === 'billing' && <BillingGst billing={s.data.billing} projection={s.data.projection} gstin={s.data.clinic.gstin} onSaved={(b, p) => s.setData({ ...s.data, billing: b, projection: p })} />}
      {tab === 'hr' && <HrRules />}
      {tab === 'gps' && <div className="stack"><GpsCheckIn /><LiveTracking /></div>}
      {tab === 'int' && <Integrations settings={s.data} onKey={(k) => s.setData({ ...s.data, integration_key: k })} />}
    </div>
  );
}
