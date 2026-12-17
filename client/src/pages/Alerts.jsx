import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { ago } from '../format.js';
import { Badge, Empty, ErrorNote, Loading, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

/** Alert types that come from the CRM area (hidden when it is switched off). */
const CRM_TYPES = ['follow_up', 'missed_call'];
const TYPE_ICON = { cctv: 'cctv', follow_up: 'phone', low_stock: 'barcode', product_check: 'barcode', machine_idle: 'machine', missed_call: 'phone', hr: 'users', doctor_overdue: 'doctor' };
const SEV_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };
const TYPES = { cctv: 'CCTV / AI', follow_up: 'Missed follow-up', low_stock: 'Low stock', product_check: 'Product not from clinic stock', machine_idle: 'Machine idle', missed_call: 'Missed call', hr: 'HR', doctor_overdue: 'Doctor overdue' };

export default function Alerts() {
  const { can, features } = useAuth();
  const [status, setStatus] = useState('open');
  const [type, setType] = useState('');
  const [error, setError] = useState('');
  const list = useApi(`/alerts${qs({ status, type })}`, { interval: 20000 });
  const rules = useApi('/alerts/rules');

  const act = async (fn) => { setError(''); try { await fn(); list.reload(); } catch (e) { setError(e.message); } };
  const setRule = (k, v) => act(async () => { rules.setData(await api.put('/alerts/rules', { [k]: v })); });

  return (
    <div className="grid-2 wide-left">
      <div className="stack">
        <div className="alerts-bar">
          <Tabs value={status} onChange={setStatus} tabs={[{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' }]} />
          <div className="alerts-tools">
            <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Alert type">
              <option value="">All types</option>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <button className="btn btn-sm" onClick={() => act(() => api.post('/alerts/check'))} title="Check now"><Icon name="refresh" size={16} /><span>Check now</span></button>
            <button className="btn btn-sm" onClick={() => act(() => api.post('/alerts/read-all'))} title="Mark all read"><Icon name="check" size={16} /><span>Mark all read</span></button>
          </div>
        </div>
        {list.data?.length > 0 && (
          <div className="alerts-summary">
            {['high', 'medium', 'low'].map((sv) => {
              const n = list.data.filter((a) => a.severity === sv).length;
              return <div key={sv} className={`alerts-count sev-${sv}`}><b>{n}</b><span>{SEV_LABEL[sv]}</span></div>;
            })}
          </div>
        )}
        <ErrorNote error={error || list.error} />
        {!list.data ? <Loading /> : list.data.length === 0 ? <section className="card"><Empty>Nothing needs your attention. 🎉</Empty></section> : (
          <ul className="alert-cards">
            {list.data.map((a) => (
              <li key={a.id} className={`alert-card sev-${a.severity} ${a.read_at ? '' : 'unread'} ${a.resolved_at ? 'resolved' : ''}`}>
                <div className="alert-head">
                  <span className="alert-icon" aria-hidden="true"><Icon name={TYPE_ICON[a.type] || 'bell'} size={18} /></span>
                  <div className="alert-meta">
                    <span className={`alert-sev sev-${a.severity}`}>{SEV_LABEL[a.severity] || a.severity}</span>
                    <span>{TYPES[a.type] || a.type}</span>
                  </div>
                  <span className="alert-time">{ago(a.created_at)}</span>
                </div>
                <div className="alert-title">{a.title}</div>
                {a.message && <div className="alert-msg">{a.message}</div>}
                {(a.link || !a.resolved_at) && (
                  <div className="alert-actions">
                    {a.resolved_at && <span className="muted small">Resolved {ago(a.resolved_at)}</span>}
                    {a.link && <Link className="btn btn-sm" to={a.link}>Open</Link>}
                    {!a.resolved_at && <button className="btn btn-sm btn-primary" onClick={() => act(() => api.post(`/alerts/${a.id}/resolve`))}><Icon name="check" size={15} /> Resolve</button>}
                  </div>
                )}
                {a.resolved_at && !a.link && <div className="alert-actions"><span className="muted small">Resolved {ago(a.resolved_at)}</span></div>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className="stack">
        <section className="card">
          <h3>Alerts the owner receives</h3>
          <p className="muted small">The ERP checks these every 3 minutes. Each alert appears once until resolved.</p>
          {rules.data && (
            <div className="stack-sm">
              {Object.entries(TYPES).filter(([k]) => features.crm || !CRM_TYPES.includes(k)).map(([k, v]) => (
                <label key={k} className="check"><input type="checkbox" checked={!!rules.data[k]} disabled={!can()} onChange={(e) => setRule(k, e.target.checked)} /> {v}</label>
              ))}
              <label className="field">
                <span>Doctor overdue after (minutes past the appointment’s end)</span>
                <input type="number" min="0" max="240" value={rules.data.doctor_overdue_minutes} disabled={!can()} onChange={(e) => setRule('doctor_overdue_minutes', Math.max(0, Number(e.target.value) || 0))} />
              </label>
              <label className="field">
                <span>Machine idle after (hours, 11 AM – 6 PM)</span>
                <input type="number" min="1" max="8" value={rules.data.machine_idle_hours} disabled={!can()} onChange={(e) => setRule('machine_idle_hours', Number(e.target.value) || 3)} />
              </label>
            </div>
          )}
        </section>
        <section className="card small muted">
          Alerts show here and on the bell at the top. To also get them on WhatsApp or SMS, connect a messaging provider. The alert list is ready for it.
        </section>
      </aside>
    </div>
  );
}
