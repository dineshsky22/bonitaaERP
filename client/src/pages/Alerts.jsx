import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { ago } from '../format.js';
import { Badge, Empty, ErrorNote, Loading, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/** Alert types that come from the CRM area (hidden when it is switched off). */
const CRM_TYPES = ['follow_up', 'missed_call'];
const TYPES = { cctv: 'CCTV / AI', follow_up: 'Missed follow-up', low_stock: 'Low stock', product_check: 'Product not from clinic stock', machine_idle: 'Machine idle', missed_call: 'Missed call', hr: 'HR' };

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
        <div className="toolbar">
          <Tabs value={status} onChange={setStatus} tabs={[{ value: 'open', label: 'Open' }, { value: 'resolved', label: 'Resolved' }, { value: 'all', label: 'All' }]} />
          <div className="row-gap">
            <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 'auto' }}>
              <option value="">All types</option>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn btn-sm" onClick={() => act(() => api.post('/alerts/check'))}><Icon name="refresh" size={16} /> Check now</button>
            <button className="btn btn-sm" onClick={() => act(() => api.post('/alerts/read-all'))}>Mark all read</button>
          </div>
        </div>
        <ErrorNote error={error || list.error} />
        <section className="card flush">
          {!list.data ? <Loading /> : list.data.length === 0 ? <Empty>Nothing needs your attention. 🎉</Empty> : (
            <ul className="list">
              {list.data.map((a) => (
                <li key={a.id} className={`list-row pad-x ${a.read_at ? '' : 'unread'}`}>
                  <span className={`sev sev-${a.severity}`} aria-hidden="true" />
                  <div className="grow">
                    <div className="row-gap wrap"><span className="strong">{a.title}</span><Badge status={a.severity} /><span className="muted small">{TYPES[a.type] || a.type}</span></div>
                    {a.message && <div className="small">{a.message}</div>}
                    <div className="muted small">{ago(a.created_at)}{a.resolved_at ? ` · resolved ${ago(a.resolved_at)}` : ''}</div>
                  </div>
                  {a.link && <Link className="btn btn-sm" to={a.link}>Open</Link>}
                  {!a.resolved_at && <button className="btn btn-sm" onClick={() => act(() => api.post(`/alerts/${a.id}/resolve`))}>Resolve</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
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
