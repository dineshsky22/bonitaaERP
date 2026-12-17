import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useApi, useTick } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { elapsed, fmtDate, fmtDateTime, fmtMins, shiftDate, todayStr } from '../format.js';
import { Badge, Empty, ErrorNote, Field, HBars, Loading, Modal, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

function TaskForm({ onClose, onSaved }) {
  const { user, can } = useAuth();
  const staff = useApi('/users/directory');
  const patients = useApi('/patients');
  const [form, setForm] = useState({ title: '', description: '', assigned_to: user.id, patient_id: '', due_date: todayStr(), priority: 'medium' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post('/tasks', form); onSaved(); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="New task" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Task *" full><input {...bind('title')} required autoFocus placeholder="e.g. Call Meena about PRP session 3" /></Field>
        <Field label="Patient (client)" hint="Links the task and its time to the patient record">
          <Select {...bind('patient_id')}>
            <option value="">— Not for a patient —</option>
            {patients.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}
          </Select>
        </Field>
        <Field label="Assign to">
          <Select {...bind('assigned_to')} disabled={!can('manager', 'doctor')}>
            {staff.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </Field>
        <Field label="Due"><input type="date" {...bind('due_date')} /></Field>
        <Field label="Priority"><Select {...bind('priority')}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
        <Field label="Details" full><textarea rows={2} {...bind('description')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Create task</button></div>
      </form>
    </Modal>
  );
}

function ManualTime({ tasks, onClose, onSaved }) {
  const [form, setForm] = useState({ task_id: '', minutes: 30, date: todayStr(), start_time: '10:00', note: '' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    const task = tasks.find((t) => String(t.id) === String(form.task_id));
    try { await api.post('/tasks/time', { ...form, patient_id: task?.patient_id }); onSaved(); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title="Add time manually" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Task" full><Select {...bind('task_id')}><option value="">General work</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={todayStr()} /></Field>
        <Field label="Started at"><input type="time" {...bind('start_time')} /></Field>
        <Field label="Minutes"><input type="number" min="1" max="720" {...bind('minutes')} /></Field>
        <Field label="Note"><input {...bind('note')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary">Add time</button></div>
      </form>
    </Modal>
  );
}

function RunningTimer({ timer, onStop }) {
  useTick(1000);
  if (!timer) return null;
  return (
    <div className="timer-bar">
      <span className="rec-dot" aria-hidden="true" />
      <span>Timer running on <b>{timer.task_title || 'general work'}</b></span>
      <span className="timer-clock">{elapsed(timer.started_at)}</span>
      <button className="btn btn-sm" onClick={onStop}><Icon name="stop" size={14} /> Stop</button>
    </div>
  );
}

function TimeReport() {
  const [range, setRange] = useState('week');
  const to = todayStr();
  const from = range === 'today' ? to : range === 'week' ? shiftDate(to, -6) : shiftDate(to, -29);
  const rep = useApi(`/tasks/time-report${qs({ from, to })}`);
  return (
    <div className="stack">
      <Tabs value={range} onChange={setRange} tabs={[{ value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'Last 30 days' }]} />
      {!rep.data ? <Loading /> : (
        <div className="grid-2">
          <section className="card">
            <h3>Time per staff member</h3>
            {rep.data.byStaff.length ? <HBars rows={rep.data.byStaff.map((s) => ({ key: s.id, label: s.name, sub: `${s.patients} patients`, value: s.minutes, display: fmtMins(s.minutes) }))} /> : <Empty>No time logged.</Empty>}
          </section>
          <section className="card flush">
            <div className="pad"><h3>Entries</h3></div>
            <div className="table-wrap" style={{ maxHeight: 420 }}>
              <table className="table compact-table">
                <thead><tr><th>When</th><th>Who</th><th>Task / patient</th><th>Time</th></tr></thead>
                <tbody>
                  {rep.data.entries.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap small">{fmtDateTime(e.started_at)}</td>
                      <td>{e.user_name}</td>
                      <td><div>{e.task_title || e.note || 'General'}</div>{e.patient_name && <div className="muted small">{e.patient_name}</div>}</td>
                      <td className="nowrap">{e.minutes == null ? <Badge status="in_progress" label="running" /> : fmtMins(e.minutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function Tasks() {
  const { user, can } = useAuth();
  const manager = can('manager');
  const [view, setView] = useState('board');
  const [col, setCol] = useState('todo'); // phones show one column at a time
  const [scope, setScope] = useState(manager ? 'all' : 'mine');
  const [adding, setAdding] = useState(false);
  const [manual, setManual] = useState(false);
  const [error, setError] = useState('');
  const tasks = useApi(`/tasks${qs({ scope })}`);
  const timer = useApi('/tasks/timer');
  const reload = () => { tasks.reload(); timer.reload(); };
  const act = async (fn) => { setError(''); try { await fn(); reload(); } catch (e) { setError(e.message); } };
  const t = todayStr();

  const cols = [['todo', 'To do'], ['in_progress', 'In progress'], ['done', 'Done']];

  return (
    <div className="stack">
      <RunningTimer timer={timer.data} onStop={() => act(() => api.post('/tasks/timer/stop'))} />
      <div className="toolbar">
        <div className="row-gap wrap">
          <Tabs value={view} onChange={setView} tabs={[{ value: 'board', label: 'Tasks' }, { value: 'time', label: 'Time report' }]} />
          {view === 'board' && manager && (
            <Select value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 'auto' }}>
              <option value="all">Everyone’s tasks</option><option value="mine">My tasks</option>
            </Select>
          )}
        </div>
        <div className="row-gap">
          <button className="btn" onClick={() => setManual(true)}><Icon name="clock" size={18} /> Add time</button>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> New task</button>
        </div>
      </div>
      <ErrorNote error={error || tasks.error} />
      {view === 'time' ? <TimeReport /> : !tasks.data ? <Loading /> : (
        <>
        {/* Phones: pick one column with a toggle instead of scrolling three columns sideways */}
        <div className="kanban-switch">
          <Tabs value={col} onChange={setCol} tabs={cols.map(([status, label]) => ({ value: status, label, count: tasks.data.filter((x) => x.status === status).length }))} />
        </div>
        <div className="kanban kanban-3">
          {cols.map(([status, label]) => {
            const items = tasks.data.filter((x) => x.status === status);
            return (
              <div key={status} className={`kcol ${col === status ? 'is-shown' : ''}`}>
                <div className="kcol-head"><span className="strong">{label}</span><span className="tab-count">{items.length}</span></div>
                <div className="kcol-body">
                  {items.map((x) => {
                    const overdue = x.due_date && x.due_date < t && x.status !== 'done';
                    const mine = x.assigned_to === user.id;
                    return (
                      <div key={x.id} className={`kcard static ${x.running_since ? 'kcard-running' : ''}`}>
                        <div className="row-gap" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <span className="strong">{x.title}</span>
                          <Badge status={x.priority} />
                        </div>
                        {x.patient_name && <Link className="link small" to={`/patients/${x.patient_id}`}>👤 {x.patient_name} · {x.patient_code}</Link>}
                        <div className="muted small">
                          {x.assigned_name}{x.due_date && <> · <span className={overdue ? 'crit-text strong' : ''}>due {fmtDate(x.due_date)}</span></>}
                          {x.logged_minutes > 0 && <> · {fmtMins(x.logged_minutes)} logged</>}
                        </div>
                        {x.status !== 'done' && (
                          <div className="row-gap" style={{ marginTop: 6 }}>
                            {mine && (x.running_since
                              ? <button className="btn btn-sm" onClick={() => act(() => api.post('/tasks/timer/stop'))}><Icon name="stop" size={14} /> Stop</button>
                              : <button className="btn btn-sm" onClick={() => act(() => api.post(`/tasks/${x.id}/start`))}><Icon name="play" size={14} /> Start</button>)}
                            <button className="btn btn-sm" onClick={() => act(() => api.put(`/tasks/${x.id}`, { status: 'done' }))}><Icon name="check" size={14} /> Done</button>
                          </div>
                        )}
                        {x.status === 'done' && <button className="link-btn small" onClick={() => act(() => api.put(`/tasks/${x.id}`, { status: 'todo' }))}>Reopen</button>}
                      </div>
                    );
                  })}
                  {!items.length && <div className="muted small pad">Nothing here.</div>}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
      {adding && <TaskForm onClose={() => setAdding(false)} onSaved={reload} />}
      {manual && tasks.data && <ManualTime tasks={tasks.data.filter((x) => x.assigned_to === user.id)} onClose={() => setManual(false)} onSaved={reload} />}
    </div>
  );
}
