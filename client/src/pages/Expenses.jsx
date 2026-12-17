import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { fmtDate, money, money0, todayStr } from '../format.js';
import { bindTo, Empty, ErrorNote, Field, HBars, Loading, Modal, Stat } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

const thisMonth = () => todayStr().slice(0, 7);
const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const shiftMonth = (m, n) => { const d = new Date(`${m}-01T00:00:00`); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const METHODS = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer' };

function ExpenseForm({ expense, categories, onClose, onSaved }) {
  const [form, setForm] = useState(expense
    ? { ...expense, with_bill: !!expense.with_bill }
    : { date: todayStr(), category: '', description: '', vendor: '', amount: '', gst_amount: '', with_bill: true, bill_no: '', payment_method: 'bank' });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const body = { ...form, with_bill: form.with_bill ? 1 : 0 };
      onSaved(expense ? await api.put(`/expenses/${expense.id}`, body) : await api.post('/expenses', body));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Date *"><input type="date" {...bind('date')} required /></Field>
        <Field label="Category *">
          <Select {...bind('category')} required>
            <option value="">Choose…</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="What was it for" full><input {...bind('description')} placeholder="e.g. Diode laser service visit" /></Field>
        <Field label="Paid to (vendor)"><input {...bind('vendor')} /></Field>
        <Field label="Amount (₹) *"><input type="number" min="0.01" step="0.01" {...bind('amount')} required /></Field>
        <Field label="Payment method">
          <Select {...bind('payment_method')}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Bill" full>
          <div className="seg" role="radiogroup" aria-label="Bill">
            <button type="button" role="radio" aria-checked={form.with_bill} className={form.with_bill ? 'on' : ''} onClick={() => setForm({ ...form, with_bill: true })}>With bill / GST invoice</button>
            <button type="button" role="radio" aria-checked={!form.with_bill} className={!form.with_bill ? 'on' : ''} onClick={() => setForm({ ...form, with_bill: false })}>Without bill</button>
          </div>
        </Field>
        {form.with_bill && <>
          <Field label="Bill no."><input {...bind('bill_no')} /></Field>
          <Field label="GST in the bill (₹)" hint="Input GST, for the accountant"><input type="number" min="0" step="0.01" {...bind('gst_amount')} /></Field>
        </>}
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Expenses() {
  const { isSuper } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const [billFilter, setBillFilter] = useState('');
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState(null);
  const [categories, setCategories] = useState([]);
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    Promise.all([api.get(`/expenses/summary?month=${month}`), api.get(`/expenses${qs({ month, with_bill: billFilter })}`)])
      .then(([s, r]) => { setSummary(s); setRows(r); }).catch((e) => setError(e.message));
  }, [month, billFilter]);
  useEffect(load, [load]);
  useEffect(() => { api.get('/expenses/categories').then(setCategories).catch(() => {}); }, []);

  const remove = async (x) => {
    if (!confirm(`Delete this expense of ${money(x.amount)}?`)) return;
    try { await api.del(`/expenses/${x.id}`); load(); } catch (e) { setError(e.message); }
  };

  const s = summary;
  const pctOf = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}% of spend` : '—');

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="row-gap">
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month" disabled={month >= thisMonth()}>›</button>
        </div>
        <button className="btn btn-primary" onClick={() => setModal({})}><Icon name="plus" size={18} /> Add expense</button>
      </div>
      <ErrorNote error={error} />

      {!s ? <Loading /> : <>
        <div className="stats-grid three">
          <Stat label="Collected from bills" value={money0(s.collected)} icon="billing"
            sub={`Treatments ${money0(s.collected_treatment)} · Products ${money0(s.collected_product)}`} />
          <Stat label="Spent" value={money0(s.spent)} icon="wallet" sub={`${s.count} expense${s.count === 1 ? '' : 's'}`} />
          <Stat label={s.net >= 0 ? 'Left over' : 'Spent more than collected'} value={money0(s.net)} icon="trend" tone={s.net < 0 ? 'warn' : undefined}
            sub="Collected minus spent" />
        </div>

        <div className="stats-grid three">
          <Stat label="Spent with a bill" value={money0(s.spent_with_bill)} sub={pctOf(s.spent_with_bill, s.spent)} />
          <Stat label="Spent without a bill" value={money0(s.spent_without_bill)} sub={pctOf(s.spent_without_bill, s.spent)}
            tone={s.spent > 0 && s.spent_without_bill / s.spent > 0.2 ? 'warn' : undefined} />
          <Stat label="GST in purchase bills" value={money0(s.gst_paid)} sub="Input GST, for the accountant" />
        </div>

        <div className="grid-2">
          <section className="card">
            <div className="card-head"><h3>Where the money went · {monthLabel(month)}</h3></div>
            {s.by_category.length === 0 ? <Empty>No expenses this month.</Empty> : (
              <HBars rows={s.by_category.map((c) => ({
                key: c.category, label: c.category, value: c.amount, display: money0(c.amount),
                sub: c.without_bill > 0 ? `${money0(c.without_bill)} without bill` : undefined,
              }))} />
            )}
          </section>

          <section className="card flush">
            <div className="card-head pad"><h3>Last 6 months</h3></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Month</th><th className="right">Collected</th><th className="right">Spent</th><th className="right">Without bill</th><th className="right">Left over</th></tr></thead>
                <tbody>
                  {s.months.map((m) => (
                    <tr key={m.month} className={m.month === month ? 'row-hl' : ''}>
                      <td className="nowrap">{monthLabel(m.month)}</td>
                      <td className="right">{money0(m.collected)}</td>
                      <td className="right">{money0(m.spent)}</td>
                      <td className="right">{money0(m.without_bill)}</td>
                      <td className={`right strong ${m.net < 0 ? 'warn-text' : ''}`}>{money0(m.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </>}

      <section className="card flush">
        <div className="card-head pad">
          <h3>Expenses · {monthLabel(month)}</h3>
          <Select value={billFilter} onChange={(e) => setBillFilter(e.target.value)} aria-label="Bill filter" style={{ width: 'auto' }}>
            <option value="">All</option>
            <option value="1">With bill</option>
            <option value="0">Without bill</option>
          </Select>
        </div>
        {!rows ? <Loading /> : rows.length === 0 ? <Empty>No expenses for this month.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Category</th><th>Details</th><th>Bill</th><th>Paid by</th><th className="right">Amount</th><th /></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id}>
                    <td className="nowrap">{fmtDate(x.date)}</td>
                    <td>{x.category}</td>
                    <td>{x.description || '—'}{x.vendor && <div className="muted small">{x.vendor}</div>}</td>
                    <td>{x.with_bill ? <span className="tag tag-gold">Bill{x.bill_no ? ` · ${x.bill_no}` : ''}</span> : <span className="tag">No bill</span>}</td>
                    <td>{METHODS[x.payment_method] || '—'}</td>
                    <td className="right strong">{money(x.amount)}</td>
                    <td className="right nowrap">
                      <button className="btn btn-sm" onClick={() => setModal({ expense: x })}>Edit</button>
                      {isSuper && <button className="btn btn-sm btn-danger-text" onClick={() => remove(x)}>Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modal && <ExpenseForm expense={modal.expense} categories={categories} onClose={() => setModal(null)} onSaved={load} />}
    </div>
  );
}
