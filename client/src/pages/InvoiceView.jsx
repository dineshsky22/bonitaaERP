import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { fmtDate, money } from '../format.js';
import { Badge, ErrorNote, Field, Modal } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { gstByRate } from '../billing.js';
import Select from '../components/Select.jsx';
import BillStaff from '../components/BillStaff.jsx';

function PaymentForm({ inv, onClose, onSaved }) {
  const due = Math.round((inv.total - inv.paid) * 100) / 100;
  const [amount, setAmount] = useState(String(due));
  const [method, setMethod] = useState('cash');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      onSaved(await api.post(`/invoices/${inv.id}/payments`, { amount: Number(amount), method }));
      onClose();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title="Record payment" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label={`Amount (due ${money(due)})`}><input type="number" min="0.01" step="0.01" max={due} value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus /></Field>
        <Field label="Method">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank transfer</option>
          </Select>
        </Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Record payment</button>
        </div>
      </form>
    </Modal>
  );
}

function StaffEdit({ inv, onClose, onSaved }) {
  const staff = useApi('/users/directory');
  const [consultedBy, setConsultedBy] = useState(String(inv.consulted_by || ''));
  const [closedBy, setClosedBy] = useState(String(inv.closed_by || ''));
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { onSaved(await api.put(`/invoices/${inv.id}/staff`, { consulted_by: consultedBy || null, closed_by: closedBy || null })); onClose(); } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={`Staff on ${inv.number}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <BillStaff staff={staff.data} product={inv.sale_type === 'product'} consultedBy={consultedBy} closedBy={closedBy} onConsulted={setConsultedBy} onClosed={setClosedBy} />
        <div className="field-full"><ErrorNote error={error || staff.error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

export default function InvoiceView() {
  const { id } = useParams();
  const { can } = useAuth();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [staffEdit, setStaffEdit] = useState(false);
  const { data: clinic } = useApi('/settings/clinic');

  const load = useCallback(() => api.get(`/invoices/${id}`).then(setInv).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  const cancel = async () => {
    if (!confirm('Cancel this invoice? Medicines on it will be returned to stock.')) return;
    try { setInv(await api.post(`/invoices/${id}/cancel`)); } catch (e) { setError(e.message); }
  };

  if (error && !inv) return <ErrorNote error={error} />;
  if (!inv) return <div className="muted">Loading…</div>;
  const due = inv.total - inv.paid;
  // Invoices made before GST billing have a single tax line and no per-item GST.
  const gst = inv.items.some((it) => it.taxable !== null && it.taxable !== undefined);
  const gstRows = gst ? gstByRate(inv.items, !!inv.interstate).filter((r) => r.rate > 0) : [];

  return (
    <div className="stack">
      <div className="toolbar no-print">
        <Link to="/billing" className="link small">← All invoices</Link>
        <div className="row-gap wrap">
          {can() && inv.status !== 'cancelled' && <button className="btn btn-danger-text" onClick={cancel}>Cancel invoice</button>}
          {inv.status !== 'cancelled' && due > 0.005 && <button className="btn" onClick={() => setPaying(true)}>Record payment</button>}
          <button className="btn btn-primary" onClick={() => window.print()}><Icon name="print" size={18} /> Print</button>
        </div>
      </div>
      <ErrorNote error={error} />

      {/* For the clinic only: not printed on the patient's bill. */}
      <section className="card no-print bill-staff">
        {inv.sale_type !== 'product' && <div><span className="muted small">Consulted by</span><b>{inv.consulted_by_name || 'Not mentioned'}</b></div>}
        <div><span className="muted small">{inv.sale_type === 'product' ? 'Sold by' : 'Deal closed by'}</span><b>{inv.closed_by_name || 'Not mentioned'}</b></div>
        <div><span className="muted small">Billed by</span><b>{inv.created_by_name || '—'}</b></div>
        {can() && <button className="btn btn-sm" onClick={() => setStaffEdit(true)}>Edit</button>}
      </section>

      <div className="card invoice">
        <div className="invoice-head">
          <div>
            <div className="brand-row"><div className="brand-mark">b</div><div><div className="strong big">{clinic?.name || 'Bonitaa Skin & Hair Clinic'}</div>
              <div className="muted small">{clinic?.address}</div>
              <div className="muted small">{clinic?.phone}{clinic?.email && ` · ${clinic.email}`}{clinic?.gstin && ` · GSTIN ${clinic.gstin}`}</div></div></div>
          </div>
          <div className="right">
            <div className="invoice-title">{gst && inv.tax > 0 ? 'TAX INVOICE' : 'INVOICE'}</div>
            <div className="mono strong">{inv.number}</div>
            <div className="muted small">{fmtDate(inv.date)}</div>
            <div style={{ marginTop: 6 }}><Badge status={inv.status} /> <span className="badge">{inv.payment_type === 'part' ? 'Part payment' : 'Full payment'}</span>{inv.sale_type === 'product' && <> <span className="badge">Product purchase</span></>}</div>
          </div>
        </div>

        <div className="invoice-to">
          <div className="muted small">Billed to</div>
          <div className="strong">{inv.patient_name} <span className="muted">({inv.patient_code})</span></div>
          <div className="small">{inv.patient_phone}{inv.patient_address ? ` · ${inv.patient_address}` : ''}</div>
          {inv.patient_gstin && <div className="small">GSTIN <span className="mono">{inv.patient_gstin}</span></div>}
          {gst && inv.place_of_supply && <div className="small muted">Place of supply: {inv.place_of_supply}</div>}
        </div>

        <table className="table">
          <thead><tr><th>#</th><th>Description</th>{gst && <th>HSN/SAC</th>}<th className="right">Qty</th><th className="right">Rate</th>{gst && <th className="right">Taxable</th>}{gst && <th className="right">GST</th>}<th className="right">Amount</th></tr></thead>
          <tbody>
            {inv.items.map((it, i) => (
              <tr key={it.id}>
                <td>{i + 1}</td>
                <td>{it.description}{it.barcode && <div className="muted small mono">{it.barcode}{it.scan_source ? ' · scanned' : ''}</div>}</td>
                {gst && <td className="mono small">{it.hsn_sac || '—'}</td>}
                <td className="right">{it.qty}</td><td className="right">{money(it.unit_price)}</td>
                {gst && <td className="right">{money(it.taxable)}</td>}
                {gst && <td className="right">{it.gst_rate}%<div className="muted small">{money(it.gst_amount)}</div></td>}
                <td className="right">{money(it.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="invoice-foot">
          <div className="grow">
            {inv.notes && <p className="small"><b>Notes:</b> {inv.notes}</p>}
            {gstRows.length > 0 && (
              <table className="table gst-table">
                <thead><tr><th>GST rate</th><th className="right">Taxable</th>{inv.interstate ? <th className="right">IGST</th> : <><th className="right">CGST</th><th className="right">SGST</th></>}</tr></thead>
                <tbody>{gstRows.map((r) => (
                  <tr key={r.rate}><td>{r.rate}%</td><td className="right">{money(r.taxable)}</td>
                    {inv.interstate ? <td className="right">{money(r.igst)}</td> : <><td className="right">{money(r.cgst)} <span className="muted">({r.rate / 2}%)</span></td><td className="right">{money(r.sgst)} <span className="muted">({r.rate / 2}%)</span></td></>}</tr>
                ))}</tbody>
              </table>
            )}
            {inv.payments.length > 0 && (
              <div className="small">
                <div className="muted">Payments</div>
                {inv.payments.map((p) => <div key={p.id}>{fmtDate(p.date)} · {p.method?.toUpperCase()} · {money(p.amount)}</div>)}
              </div>
            )}
          </div>
          <div className="totals">
            <div><span>Subtotal</span><span>{money(inv.subtotal)}</span></div>
            {inv.discount > 0 && <div><span>Discount</span><span>− {money(inv.discount)}</span></div>}
            {!gst && inv.tax > 0 && <div><span>Tax ({inv.tax_percent}%)</span><span>{money(inv.tax)}</span></div>}
            {gst && inv.tax > 0 && (inv.interstate
              ? <div><span>IGST</span><span>{money(inv.igst)}</span></div>
              : <><div><span>CGST</span><span>{money(inv.cgst)}</span></div><div><span>SGST</span><span>{money(inv.sgst)}</span></div></>)}
            <div className="grand"><span>Total</span><span>{money(inv.total)}</span></div>
            <div><span>Paid</span><span>{money(inv.paid)}</span></div>
            {inv.status !== 'cancelled' && <div className="strong"><span>Balance due</span><span>{money(due)}</span></div>}
          </div>
        </div>
        <div className="muted small center print-only">Thank you for visiting Bonitaa!</div>
      </div>

      {staffEdit && <StaffEdit inv={inv} onClose={() => setStaffEdit(false)} onSaved={setInv} />}
      {paying && <PaymentForm inv={inv} onClose={() => setPaying(false)} onSaved={setInv} />}
    </div>
  );
}
