import { useState } from 'react';
import { Link } from 'react-router-dom';
import { qs } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtDate, money0, todayStr } from '../format.js';
import { Empty, ErrorNote, Field, Loading, Stat } from '../components/ui.jsx';

const lastDay = (month) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };

/** Billing → Staff-wise: who consulted and who closed the deals in a month, to work out incentives. */
export default function StaffSales() {
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const rep = useApi(`/invoices/by-staff${qs({ from: `${month}-01`, to: lastDay(month) })}`);
  const d = rep.data;
  return (
    <>
      <div className="toolbar">
        <Field label="Month"><input type="month" value={month} max={todayStr().slice(0, 7)} onChange={(e) => setMonth(e.target.value || todayStr().slice(0, 7))} /></Field>
      </div>
      <ErrorNote error={rep.error} />
      {!d ? !rep.error && <Loading /> : <>
        <div className="stats-grid three">
          <Stat label="Bills this month" value={d.total.count} />
          <Stat label="Collected" value={money0(d.total.collected)} sub={`${money0(d.total.billed)} billed`} />
          <Stat label="Bills with a name missing" value={d.missing_count} tone={d.missing_count ? 'warn' : undefined} sub="Listed below" />
        </div>
        <section className="card flush">
          <div className="pad"><h3>Staff-wise sales</h3><p className="muted small" style={{ margin: 0 }}>One bill counts for the person who consulted and also for the person who closed it. Cancelled bills are left out.</p></div>
          {d.staff.length === 0 ? <Empty>No names on this month’s bills yet.</Empty> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Staff</th><th className="num">Consulted</th><th className="num">Consulted: collected</th><th className="num">Deals closed</th><th className="num">Closed: billed</th><th className="num">Closed: collected</th></tr></thead>
                <tbody>
                  {d.staff.map((u) => (
                    <tr key={u.id}>
                      <td><div className="strong">{u.name}</div><div className="muted small">{u.title}</div></td>
                      <td className="num">{u.consulted.count}</td><td className="num">{money0(u.consulted.collected)}</td>
                      <td className="num">{u.closed.count}</td><td className="num">{money0(u.closed.billed)}</td><td className="num strong">{money0(u.closed.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {d.missing.length > 0 && (
          <section className="card flush">
            <div className="pad"><h3>Bills with a name missing</h3><p className="muted small" style={{ margin: 0 }}>Open the bill and choose <b>Edit</b> in the staff card.{d.missing_count > d.missing.length ? ` Showing the latest ${d.missing.length} of ${d.missing_count}.` : ''}</p></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Invoice</th><th>Date</th><th>Patient / customer</th><th className="num">Total</th><th>Missing</th></tr></thead>
                <tbody>
                  {d.missing.map((b) => (
                    <tr key={b.id}>
                      <td><Link className="link mono" to={`/billing/${b.id}`}>{b.number}</Link></td>
                      <td className="nowrap">{fmtDate(b.date)}</td><td>{b.patient_name}</td><td className="num">{money0(b.total)}</td>
                      <td className="small">{[b.sale_type !== 'product' && !b.consulted_by && 'Consulted by', !b.closed_by && (b.sale_type === 'product' ? 'Sold by' : 'Closed by')].filter(Boolean).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </>}
    </>
  );
}
