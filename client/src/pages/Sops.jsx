import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { DEPT_LABEL, ago, fmtDateTime } from '../format.js';
import { Empty, ErrorNote, Field, Loading, Modal, Tabs } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

const SAMPLE = `Patient check-out
1. Confirm all treatments done are on the bill
2. Collect payment and give the printed invoice
3. Book the next session before the patient leaves
4. Explain aftercare and give the aftercare sheet
5. Ask for a Google review (optional)`;

function ImportSop({ onClose, onSaved }) {
  const [text, setText] = useState(SAMPLE);
  const [department, setDepartment] = useState('clinical');
  const [frequency, setFrequency] = useState('per_event');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try { onSaved(await api.post('/sops', { text, department, frequency })); onClose(); } catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Add SOP from text" onClose={onClose} wide>
      <p className="muted small">Paste the SOP as you have it in Word or WhatsApp. First line = title. Each numbered or bulleted line = one checklist step. Add “(optional)” to steps that may be skipped.</p>
      <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} className="mono" />
      <div className="form-grid" style={{ marginTop: 10 }}>
        <Field label="Department"><Select value={department} onChange={(e) => setDepartment(e.target.value)}>{Object.entries(DEPT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="When"><Select value={frequency} onChange={(e) => setFrequency(e.target.value)}><option value="daily">Every day</option><option value="per_event">Each time it happens</option><option value="once">Once</option></Select></Field>
      </div>
      <ErrorNote error={error} />
      <div className="form-actions" style={{ marginTop: 12 }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Create checklist</button></div>
    </Modal>
  );
}

function RunChecklist({ sopId, onClose, onDone }) {
  const sop = useApi(`/sops/${sopId}`);
  const [run, setRun] = useState(null);
  const [checked, setChecked] = useState([]);
  const [ref, setRef] = useState('');
  const [error, setError] = useState('');
  const start = async () => {
    setError('');
    try { setRun(await api.post(`/sops/${sopId}/runs`, { ref })); } catch (e) { setError(e.message); }
  };
  const toggle = async (id) => {
    const next = checked.includes(id) ? checked.filter((x) => x !== id) : [...checked, id];
    setChecked(next);
    try { await api.put(`/sops/runs/${run.id}`, { checked: next }); } catch (e) { setError(e.message); }
  };
  const complete = async () => {
    setError('');
    try { await api.put(`/sops/runs/${run.id}`, { checked, complete: true }); onDone(); onClose(); } catch (e) { setError(e.message); }
  };
  const s = sop.data;
  return (
    <Modal title={s ? s.title : 'Checklist'} onClose={onClose}>
      {!s ? <Loading /> : !run ? (
        <div className="stack">
          <div className="muted small">{s.code} · v{s.version} · {s.steps.length} steps</div>
          <ol className="sop-steps">{s.steps.map((st) => <li key={st.id}>{st.text}{!st.required && <span className="muted small"> (optional)</span>}</li>)}</ol>
          <Field label="For (optional)" hint="Patient name, machine, date…"><input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <ErrorNote error={error} />
          <div className="form-actions"><button className="btn btn-primary" onClick={start}><Icon name="play" size={16} /> Start checklist</button></div>
        </div>
      ) : (
        <div className="stack">
          <div className="progress"><div style={{ width: `${(checked.length / s.steps.length) * 100}%` }} /></div>
          <ul className="checklist">
            {s.steps.map((st) => (
              <li key={st.id}>
                <label className="check">
                  <input type="checkbox" checked={checked.includes(st.id)} onChange={() => toggle(st.id)} />
                  <span><b>{st.step_no}.</b> {st.text}{!st.required && <span className="muted small"> (optional)</span>}</span>
                </label>
              </li>
            ))}
          </ul>
          <ErrorNote error={error} />
          <div className="form-actions"><button className="btn" onClick={onClose}>Save &amp; close</button><button className="btn btn-primary" onClick={complete}><Icon name="check" size={16} /> Complete</button></div>
        </div>
      )}
    </Modal>
  );
}

export default function Sops() {
  const { can } = useAuth();
  const [tab, setTab] = useState('library');
  const [running, setRunning] = useState(null);
  const [importing, setImporting] = useState(false);
  const list = useApi('/sops');
  const runs = useApi('/sops/runs');
  const reload = () => { list.reload(); runs.reload(); };
  if (!list.data) return <Loading />;
  const depts = [...new Set(list.data.map((s) => s.department))];
  return (
    <div className="stack">
      <div className="toolbar">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'library', label: 'SOP library' }, { value: 'runs', label: 'Checklist log' }]} />
        {can('manager') && <button className="btn btn-primary" onClick={() => setImporting(true)}><Icon name="plus" size={18} /> Add SOP</button>}
      </div>
      {tab === 'library' ? (
        <>
          {depts.map((d) => (
            <div key={d} className="stack-sm">
              <h3 className="section-label">{DEPT_LABEL[d] || d || 'General'}</h3>
              <div className="sop-grid">
                {list.data.filter((s) => s.department === d).map((s) => (
                  <section key={s.id} className="card sop-card">
                    <div className="muted small">{s.code} · v{s.version} · {s.frequency === 'daily' ? 'every day' : s.frequency === 'once' ? 'once' : 'each time'}</div>
                    <h3>{s.title}</h3>
                    {s.description && <p className="small muted">{s.description}</p>}
                    <div className="small">{s.step_count} steps · run {s.runs_today} time(s) today · {s.runs_completed} completed</div>
                    <button className="btn btn-sm btn-primary" onClick={() => setRunning(s.id)}><Icon name="check" size={14} /> Run checklist</button>
                  </section>
                ))}
              </div>
            </div>
          ))}
          <section className="card small muted">
            <b>SOP sync:</b> when the SOP document changes, post it to <code className="code">POST /api/integrations/sops</code> with the integration key.
            Steps are re-created and the version goes up, so staff always tick the latest steps.
          </section>
        </>
      ) : (
        <section className="card flush">
          {!runs.data ? <Loading /> : runs.data.length === 0 ? <Empty>No checklists run yet.</Empty> : (
            <table className="table">
              <thead><tr><th>Started</th><th>SOP</th><th>By</th><th>For</th><th>Progress</th></tr></thead>
              <tbody>
                {runs.data.map((r) => {
                  const n = JSON.parse(r.checked || '[]').length;
                  return (
                    <tr key={r.id}>
                      <td className="nowrap">{fmtDateTime(r.started_at)}</td>
                      <td><div className="strong">{r.title}</div><div className="muted small">{r.code}</div></td>
                      <td>{r.user_name}</td>
                      <td className="small">{r.ref || '—'}</td>
                      <td>{r.completed_at ? <span className="good-text small">✓ Completed {ago(r.completed_at)}</span> : <span className="warn-text small">{n}/{r.step_count} steps · open</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      {running && <RunChecklist sopId={running} onClose={() => setRunning(null)} onDone={reload} />}
      {importing && <ImportSop onClose={() => setImporting(false)} onSaved={reload} />}
    </div>
  );
}
