import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { ErrorNote } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';

/** Suggested questions, each shown only when this person has the data tool it needs. */
const SUGGESTIONS = [
  ['Summarise today for me', 'day_summary'],
  ['How many leads came this week and which source converts best?', 'leads_report'],
  ['Who is absent or late today?', 'attendance_report'],
  ['Which stock items need reordering?', 'stock_status'],
  ['How much was each machine used this week?', 'machine_usage'],
  ['Read me today’s CCTV alerts and what I should act on', 'cctv_events'],
  ['Draft WhatsApp follow-ups for the walk-ins due today', 'follow_ups_due'],
  ['How much did we collect this month, and who has pending dues?', 'billing_report'],
  ['What revenue should we expect next quarter?', 'revenue_projection'],
  ['How much GST did we collect this month?', 'gst_report'],
  ['Which doctor had the most completed appointments this month?', 'doctors_overview'],
  ['How are our doctors performing in consultations?', 'doctor_performance'],
  ['Who has pending leave or overtime to approve?', 'leave_overtime'],
];

const REPORTS = [
  ['day_summary', 'Today at a glance'], ['follow_ups_due', 'Follow-ups due'], ['billing_report', 'Collections today'],
  ['attendance_report', 'Attendance today'], ['stock_status?low_only=1', 'Low stock'], ['machine_usage', 'Machine usage today'],
  ['cctv_events', 'CCTV events today'], ['open_alerts', 'Open alerts'], ['revenue_projection', 'Revenue projection'],
  ['gst_report', 'GST this month'], ['payroll_summary', 'Payroll this month'], ['doctors_overview', 'Doctors (30 days)'],
  ['tasks_report', 'Open tasks'], ['leave_overtime', 'Leave & OT to approve'], ['attendance_range', 'Attendance (7 days)'],
];

/** Minimal, safe markdown: **bold**, bullet lists, headings, paragraphs. */
function Markdown({ text }) {
  const inline = (s, k) => s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={`${k}-${i}`}>{part.slice(2, -2)}</strong> : part);
  const blocks = [];
  let list = null;
  text.split('\n').forEach((raw, i) => {
    const line = raw.trimEnd();
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      if (!list) { list = []; blocks.push({ type: 'ul', items: list }); }
      list.push(inline(li[1], i));
      return;
    }
    list = null;
    if (!line.trim()) return;
    const hd = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(hd ? { type: 'h', content: inline(hd[1], i) } : { type: 'p', content: inline(line, i) });
  });
  return (
    <div className="md">
      {blocks.map((b, i) => b.type === 'ul'
        ? <ul key={i}>{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
        : b.type === 'h' ? <p key={i} className="strong">{b.content}</p> : <p key={i}>{b.content}</p>)}
    </div>
  );
}

function DataView({ value }) {
  if (Array.isArray(value)) {
    if (!value.length) return <div className="muted small">Nothing to show.</div>;
    if (typeof value[0] !== 'object') return <span>{value.join(', ')}</span>;
    const cols = Object.keys(value[0]).filter((c) => !['id'].includes(c)).slice(0, 7);
    return (
      <div className="table-wrap"><table className="table compact-table">
        <thead><tr>{cols.map((c) => <th key={c}>{c.replace(/_/g, ' ')}</th>)}</tr></thead>
        <tbody>{value.slice(0, 30).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{r[c] == null ? '—' : typeof r[c] === 'object' ? JSON.stringify(r[c]) : String(r[c])}</td>)}</tr>)}</tbody>
      </table></div>
    );
  }
  if (value && typeof value === 'object') {
    return (
      <dl className="kv">
        {Object.entries(value).map(([k, v]) => (
          <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{v && typeof v === 'object'
            ? Array.isArray(v) && v.length && v[0] && 'n' in v[0] && Object.keys(v[0]).length === 2
              ? v.map((x) => `${Object.values(x)[0]}: ${x.n}`).join(' · ') || '—'
              : <DataView value={v} />
            : String(v ?? '—')}</dd></div>
        ))}
      </dl>
    );
  }
  return <span>{String(value)}</span>;
}

export default function Assistant() {
  const status = useApi('/assistant/status');
  const tools = useApi('/assistant/tools');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  const endRef = useRef(null);

  // Scroll only the chat log (not the whole page) to the newest message.
  useEffect(() => {
    const log = endRef.current?.parentElement;
    if (log && (messages.length || busy)) log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const ask = async (q) => {
    const question = (q ?? input).trim();
    if (!question || busy) return;
    const next = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setInput(''); document.querySelector('.chat-input textarea')?.style.removeProperty('height');
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/assistant/chat', { messages: next.map(({ role, content }) => ({ role, content })) });
      setMessages([...next, { role: 'assistant', content: res.reply, tools: res.tools_used }]);
    } catch (e) {
      setError(e.message);
      setMessages(messages);
      setInput(question);
    } finally {
      setBusy(false);
    }
  };

  const openReport = async (key, label) => {
    setReport({ label, loading: true });
    try {
      const [name, query] = key.split('?');
      setReport({ label, data: await api.get(`/assistant/report/${name}${query ? `?${query}` : ''}`) });
    } catch (e) { setReport({ label, error: e.message }); }
  };

  const notConnected = status.data && !status.data.configured;
  const { isSuper } = useAuth();

  return (
    <div className="assistant">
      <section className="card chat">
        <div className="chat-head">
          <div className="row-gap">
            <span className="ai-mark"><Icon name="sparkle" size={18} /></span>
            <div>
              <div className="strong">Bonitaa AI</div>
              <div className="muted small">Answers from live clinic data · powered by Claude</div>
            </div>
          </div>
          {messages.length > 0 && <button className="btn btn-sm" onClick={() => setMessages([])}>New chat</button>}
        </div>

        {notConnected && (
          <div className="alert-warn small chat-note">
            <strong>Bonitaa AI is not connected yet.</strong> Quick reports still work.
            {isSuper && <> Admin: on the server run <code>ant auth login</code> or set <code>ANTHROPIC_API_KEY</code>, then restart the API.</>}
          </div>
        )}

        <div className="chat-log">
          {messages.length === 0 && (
            <div className="chat-empty">
              <p className="muted">Try one of these:</p>
              <div className="suggestions">
                {SUGGESTIONS.filter(([, tool]) => tools.data?.includes(tool)).map(([s]) => <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg msg-${m.role}`}>
              {m.role === 'assistant' ? <Markdown text={m.content} /> : m.content}
              {m.tools?.length > 0 && <div className="msg-meta">Checked: {m.tools.map((t) => t.replace(/_/g, ' ')).join(', ')}</div>}
            </div>
          ))}
          {busy && <div className="msg msg-assistant"><span className="typing"><i /><i /><i /></span> <span className="muted small">Reading ERP data…</span></div>}
          <div ref={endRef} />
        </div>
        <ErrorNote error={error} />
        <form className="chat-input" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <textarea rows={1} value={input} placeholder="Ask Bonitaa AI…" aria-label="Ask Bonitaa AI"
            onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 110)}px`; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} />
          <button className="chat-send" disabled={busy || !input.trim()} aria-label="Send"><Icon name="send" size={17} /></button>
        </form>
      </section>

      <aside className="stack">
        <section className="card">
          <h3>Quick reports</h3>
          <p className="muted small">The same live data Bonitaa AI reads, in one tap.</p>
          <div className="report-btns">
            {REPORTS.filter(([k]) => tools.data?.includes(k.split('?')[0])).map(([k, label]) => <button key={k} className="btn btn-sm" onClick={() => openReport(k, label)}>{label}</button>)}
          </div>
        </section>
        {report && (
          <section className="card">
            <div className="card-head"><h3>{report.label}</h3><button className="icon-btn" onClick={() => setReport(null)} aria-label="Close"><Icon name="close" size={18} /></button></div>
            {report.loading ? <div className="muted">Loading…</div> : report.error ? <ErrorNote error={report.error} /> : <DataView value={report.data} />}
          </section>
        )}
        <section className="card small muted">
          <b>Privacy:</b> questions and the data Claude reads are sent to Anthropic’s API to produce the answer. Claude can only read; it cannot change records.
        </section>
      </aside>
    </div>
  );
}
