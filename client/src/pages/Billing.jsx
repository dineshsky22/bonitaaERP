import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import { fmtDate, money } from '../format.js';
import { Badge, Empty, ErrorNote, Tabs } from '../components/ui.jsx';
import { useAuth } from '../auth.jsx';
import StaffSales from './StaffSales.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

export default function Billing() {
  const { can } = useAuth();
  const [tab, setTab] = useState('bills');
  const seesStaff = can('manager');
  return (
    <div className="stack">
      {seesStaff && <Tabs value={tab} onChange={setTab} tabs={[{ value: 'bills', label: 'Invoices' }, { value: 'staff', label: 'Staff-wise sales' }]} />}
      {tab === 'staff' && seesStaff ? <StaffSales /> : <Invoices />}
    </div>
  );
}

function Invoices() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [saleType, setSaleType] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      api.get(`/invoices${qs({ q, status, sale_type: saleType })}`).then(setRows).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q, status, saleType]);

  const live = (rows || []).filter((r) => r.status !== 'cancelled');
  const totals = {
    billed: live.reduce((s, r) => s + r.total, 0),
    collected: live.reduce((s, r) => s + r.paid, 0),
  };

  return (
    <>
      <div className="toolbar">
        <div className="row-gap wrap">
          <div className="search">
            <Icon name="search" size={18} />
            <input placeholder="Search invoice no., patient or phone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All invoices</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partially paid</option>
            <option value="paid">Paid</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select value={saleType} onChange={(e) => setSaleType(e.target.value)} aria-label="Bill type">
            <option value="">All bill types</option>
            <option value="treatment">Consultation / treatment</option>
            <option value="product">Product purchase only</option>
          </Select>
        </div>
        <div className="row-gap wrap">
          <Link to="/billing/new?type=product" className="btn"><Icon name="barcode" size={18} /> Product bill</Link>
          <Link to="/billing/new" className="btn btn-primary"><Icon name="plus" size={18} /> New invoice</Link>
        </div>
      </div>
      <ErrorNote error={error} />

      {rows && rows.length > 0 && (
        <div className="stats-grid three">
          <div className="card stat"><div className="stat-label">Billed (shown)</div><div className="stat-value">{money(totals.billed)}</div></div>
          <div className="card stat"><div className="stat-label">Collected</div><div className="stat-value">{money(totals.collected)}</div></div>
          <div className="card stat"><div className="stat-label">Balance due</div><div className="stat-value">{money(totals.billed - totals.collected)}</div></div>
        </div>
      )}

      <div className="card flush">
        {!rows ? <div className="pad muted">Loading…</div> : rows.length === 0 ? <Empty>No invoices found.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Invoice</th><th>Date</th><th>Patient / customer</th><th>Consulted / closed by</th><th className="right">Total</th><th className="right">Paid</th><th className="right">Due</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => navigate(`/billing/${r.id}`)}>
                    <td className="mono strong">{r.number}</td>
                    <td className="nowrap">{fmtDate(r.date)}</td>
                    <td>{r.patient_name}<div className="muted small">{r.patient_code}{r.sale_type === 'product' && <> · <span className="tag">Product purchase</span></>}</div></td>
                    <td className="small">{r.sale_type !== 'product' && <div>{r.consulted_by_name || '—'}</div>}<div className="muted">{r.closed_by_name ? `Closed: ${r.closed_by_name}` : 'Closed: —'}</div></td>
                    <td className="right">{money(r.total)}</td>
                    <td className="right">{money(r.paid)}</td>
                    <td className="right">{r.status === 'cancelled' ? '—' : money(r.total - r.paid)}</td>
                    <td><Badge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
