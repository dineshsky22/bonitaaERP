import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { money, todayStr, fmtDate } from '../format.js';
import { ErrorNote, Field, Modal } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { computeInvoice, GST_RATES, isInterstate } from '../billing.js';
import { browserCameraScan, emitScan, inNativeApp, listenForScannerGun, onScan, scanWithAppCamera, startBrowserCamera } from '../scanner.js';
import Select from '../components/Select.jsx';
import BillStaff from '../components/BillStaff.jsx';

let lineKey = 0;
const SOURCE_LABEL = { scanner: 'Scanner', camera: 'Camera', demo: 'Demo scan' };

/** On-screen scanner for demos: "points" the scanner at a product pack. */
function DemoScanner({ products, onClose }) {
  const [q, setQ] = useState('');
  const list = products.filter((m) => `${m.name} ${m.barcode}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Demo scanner" onClose={onClose}>
      <p className="muted small">For demos only: tap a pack to scan its barcode. Real billing uses the scanner gun or the phone camera. Turn this off in Settings → Billing &amp; GST.</p>
      <input placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} autoFocus style={{ marginBottom: 10 }} />
      <div className="demo-scan-list">
        {list.map((m) => (
          <button type="button" key={m.id} className="demo-scan-item" disabled={m.stock <= 0} onClick={() => emitScan(m.barcode, 'demo')}>
            <span className="barcode-art" aria-hidden="true" />
            <span className="grow"><span className="strong">{m.name}</span><span className="muted small mono block">{m.barcode}</span></span>
            <span className="small muted">{m.stock > 0 ? `${m.stock} in stock` : 'Out of stock'}</span>
          </button>
        ))}
        {list.length === 0 && <div className="empty">No products match.</div>}
      </div>
    </Modal>
  );
}

/** Browser camera scanner (Chrome on Android and some laptops). The Android app uses its native scanner instead. */
function CameraScanner({ onClose }) {
  const video = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = () => {};
    startBrowserCamera(video.current, setError).then((s) => { stop = s; });
    const off = onScan(() => onClose());
    return () => { stop(); off(); };
  }, [onClose]);
  return (
    <Modal title="Scan with camera" onClose={onClose}>
      <video ref={video} className="scan-video" muted playsInline />
      <p className="muted small center">Hold the barcode inside the frame.</p>
      <ErrorNote error={error} />
    </Modal>
  );
}

export default function InvoiceNew() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [cfg, setCfg] = useState(null);
  const [patients, setPatients] = useState([]);
  const [services, setServices] = useState([]);
  const [products, setProducts] = useState([]);
  const [patientId, setPatientId] = useState(params.get('patient') || '');
  // 'treatment' = consultation / treatment bill for a patient; 'product' = product purchase only (buyer is not counted as a patient visit).
  const [billType, setBillType] = useState(params.get('type') === 'product' && !params.get('appointment') ? 'product' : 'treatment');
  const [people, setPeople] = useState([]);
  const [custPhone, setCustPhone] = useState('');
  const [custName, setCustName] = useState('');
  const [patientGstin, setPatientGstin] = useState('');
  // Who consulted and who closed the deal: used for staff incentives.
  const [staff, setStaff] = useState([]);
  const [consultedBy, setConsultedBy] = useState('');
  const [closedBy, setClosedBy] = useState('');
  const [appointment, setAppointment] = useState(null);
  const [lines, setLines] = useState([]);
  const [discount, setDiscount] = useState('');
  const [paymentType, setPaymentType] = useState('full');
  const [paidNow, setPaidNow] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(todayStr());
  const [error, setError] = useState('');
  const [scanMsg, setScanMsg] = useState(null); // { ok, text }
  const [scanBox, setScanBox] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const scanInput = useRef(null);

  useEffect(() => {
    Promise.all([api.get('/invoices/config'), api.get('/patients?kind=all'), api.get('/services'), api.get('/medicines')])
      .then(([c, p, s, m]) => { setCfg(c); setPeople(p); setPatients(p.filter((x) => x.kind !== 'customer')); setServices(s.filter((x) => x.active !== 0)); setProducts(m); })
      .catch((e) => setError(e.message));
    api.get('/users/directory').then(setStaff).catch((e) => setError(e.message));
    const apptId = params.get('appointment');
    if (apptId) {
      api.get(`/appointments/${apptId}`).then((a) => {
        setAppointment(a);
        setPatientId(String(a.patient_id));
        if (a.doctor_id) setConsultedBy(String(a.doctor_id));
      }).catch((e) => setError(e.message));
    }
  }, [params]);

  // Bill the appointment's service once the service list (with its GST rate) is loaded.
  useEffect(() => {
    if (!appointment?.service_id || !services.length) return;
    const s = services.find((x) => x.id === appointment.service_id);
    setLines((l) => (l.length ? l : [{ key: ++lineKey, item_type: 'service', item_id: appointment.service_id, description: appointment.service_name,
      qty: 1, unit_price: appointment.service_price, gst_rate: s?.gst_rate ?? 18, hsn_sac: s?.sac }]));
  }, [appointment, services]);

  const linesRef = useRef(lines);
  linesRef.current = lines;
  const addProductLine = useCallback((m, source) => {
    const cur = linesRef.current;
    const existing = cur.find((l) => l.item_type === 'medicine' && l.item_id === m.id);
    if (existing) {
      if (existing.qty + 1 > m.stock) return setScanMsg({ ok: false, text: `Only ${m.stock} of ${m.name} in stock` });
      setScanMsg({ ok: true, text: `${m.name}: quantity ${existing.qty + 1}` });
      return setLines(cur.map((l) => (l.key === existing.key ? { ...l, qty: l.qty + 1, scan_source: source || l.scan_source } : l)));
    }
    setScanMsg({ ok: true, text: `Added ${m.name}` });
    setLines([...cur, { key: ++lineKey, item_type: 'medicine', item_id: m.id, description: m.name, qty: 1, unit_price: m.price,
      gst_rate: m.gst_rate ?? 18, hsn_sac: m.hsn, stock: m.stock, barcode: m.barcode, scan_source: source }]);
  }, []);

  // Every scan (scanner gun, camera, demo) arrives here.
  useEffect(() => {
    const stopGun = listenForScannerGun();
    const off = onScan(async (code, source) => {
      setScanBox('');
      try {
        addProductLine(await api.get(`/invoices/scan/${encodeURIComponent(code)}`), source);
      } catch (e) { setScanMsg({ ok: false, text: e.message }); }
    });
    return () => { stopGun(); off(); };
  }, [addProductLine]);

  const addService = (id) => {
    const s = services.find((x) => String(x.id) === id);
    if (s) setLines((l) => [...l, { key: ++lineKey, item_type: 'service', item_id: s.id, description: s.name, qty: 1, unit_price: s.price, gst_rate: s.gst_rate ?? 18, hsn_sac: s.sac }]);
  };
  const addProductManually = (id) => {
    const m = products.find((x) => String(x.id) === id);
    if (m) addProductLine(m, null);
  };
  const addCustom = () => setLines((l) => [...l, { key: ++lineKey, item_type: 'other', item_id: null, description: '', qty: 1, unit_price: 0, gst_rate: 18, hsn_sac: '' }]);
  const updateLine = (key, patch) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const removeLine = (key) => setLines((l) => l.filter((x) => x.key !== key));
  const lessOne = (l) => (l.qty <= 1 ? removeLine(l.key) : updateLine(l.key, { qty: l.qty - 1 }));

  const productSale = billType === 'product';
  const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);
  const knownBuyer = productSale && digits(custPhone).length === 10 ? people.find((p) => digits(p.phone) === digits(custPhone)) : null;
  const switchType = (type) => {
    setBillType(type);
    setError('');
    // A product purchase bill only has products.
    if (type === 'product') setLines((l) => l.filter((x) => x.item_type === 'medicine'));
  };

  const gstOn = !!cfg?.gst_enabled;
  const scanOnly = !!cfg?.require_scan;
  const interstate = gstOn && isInterstate(patientGstin, cfg);
  const t = useMemo(() => computeInvoice(lines, discount, { enabled: gstOn, inclusive: !!cfg?.prices_include_gst, interstate }),
    [lines, discount, gstOn, cfg, interstate]);
  const paying = paymentType === 'full' ? t.total : Math.min(Number(paidNow) || 0, t.total);

  const manualTyped = (e) => {
    // A scanner gun's Enter is caught before it gets here, so an Enter here means the code was typed by hand.
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!scanBox.trim()) return;
    setScanBox('');
    setScanMsg({ ok: false, text: 'Barcodes cannot be typed in. Scan the pack with the scanner or camera.' });
  };

  const closeCamera = useCallback(() => setCameraOpen(false), []);
  const openCamera = () => (inNativeApp ? scanWithAppCamera() : setCameraOpen(true));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!productSale && !patientId) return setError('Select a patient');
    if (productSale && !knownBuyer && (!custName.trim() || digits(custPhone).length !== 10)) return setError("Enter the customer's name and 10-digit phone number");
    if (!lines.length) return setError('Add at least one item');
    if (paymentType === 'part' && t.total > 0 && paying >= t.total) return setError('The whole amount is being paid. Choose Full payment.');
    setBusy(true);
    try {
      const inv = await api.post('/invoices', {
        sale_type: billType,
        ...(productSale
          ? (knownBuyer ? { patient_id: knownBuyer.id } : { customer: { name: custName.trim(), phone: custPhone.trim() } })
          : { patient_id: Number(patientId), appointment_id: appointment?.id || null }),
        date,
        items: lines.map(({ item_type, item_id, description, qty, unit_price, gst_rate, hsn_sac, barcode, scan_source }) => ({
          item_type, item_id, description, qty: Number(qty), unit_price: Number(unit_price), gst_rate, hsn_sac, barcode, scan_source })),
        discount: Number(discount) || 0,
        payment_type: paymentType,
        paid_amount: paying,
        payment_method: method,
        patient_gstin: patientGstin.trim().toUpperCase(),
        consulted_by: productSale ? null : consultedBy || null,
        closed_by: closedBy || null,
        notes,
      });
      navigate(`/billing/${inv.id}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <div>
        <Link to="/billing" className="link small">← All invoices</Link>
        <h2 className="page-title">{productSale ? 'New product bill' : 'New invoice'}</h2>
        {appointment && <p className="muted">For appointment on {fmtDate(appointment.date)} with {appointment.doctor_name}</p>}
      </div>

      {!appointment && (
        <section className="card">
          <Field label="Bill type" full>
            <div className="seg" role="radiogroup" aria-label="Bill type">
              <button type="button" role="radio" aria-checked={!productSale} className={!productSale ? 'on' : ''} onClick={() => switchType('treatment')}>Consultation / treatment</button>
              <button type="button" role="radio" aria-checked={productSale} className={productSale ? 'on' : ''} onClick={() => switchType('product')}>Product purchase only</button>
            </div>
          </Field>
          <p className="muted small" style={{ marginTop: 6 }}>
            {productSale
              ? 'For someone who only buys products. They are saved as a customer, not a patient, and the bill is not counted as a consultation.'
              : 'For a patient who had a consultation or treatment. Products can be added to the same bill.'}
          </p>
        </section>
      )}

      <section className="card form-grid">
        {productSale ? <>
          <Field label="Customer phone *">
            <input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} inputMode="tel" placeholder="10-digit mobile number" />
          </Field>
          <Field label="Customer name *" hint={knownBuyer ? `Already in the records: ${knownBuyer.name} (${knownBuyer.code}${knownBuyer.kind === 'customer' ? ', customer' : ', patient'})` : undefined}>
            <input value={knownBuyer ? knownBuyer.name : custName} onChange={(e) => setCustName(e.target.value)} disabled={!!knownBuyer} placeholder="Name" />
          </Field>
        </> : (
          <Field label="Patient *">
            <Select value={patientId} onChange={(e) => setPatientId(e.target.value)} required disabled={!!appointment}>
              <option value="">Select patient</option>
              {patients.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.phone} ({p.code})</option>)}
            </Select>
          </Field>
        )}
        <Field label="Invoice date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        <BillStaff staff={staff} product={productSale} consultedBy={consultedBy} closedBy={closedBy} onConsulted={setConsultedBy} onClosed={setClosedBy} />
        {gstOn && (
          <Field label={`${productSale ? 'Customer' : 'Patient'} GSTIN (only for business bills)`}>
            <input value={patientGstin} onChange={(e) => setPatientGstin(e.target.value.toUpperCase())} maxLength={15} placeholder="e.g. 33ABCDE1234F1Z5" />
          </Field>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h3>Products</h3>{scanOnly && <span className="badge badge-gold"><Icon name="barcode" size={13} /> Scan only</span>}</div>
        <div className="scan-panel">
          <div className="scan-box">
            <Icon name="barcode" size={26} />
            <input ref={scanInput} value={scanBox} onChange={(e) => setScanBox(e.target.value)} onKeyDown={manualTyped}
              placeholder="Click here, then scan the pack with the scanner" aria-label="Barcode scan box" autoComplete="off" />
          </div>
          <div className="row-gap wrap">
            {(inNativeApp || browserCameraScan) && <button type="button" className="btn" onClick={openCamera}><Icon name="camera" size={16} /> Scan with camera</button>}
            {cfg?.demo_scanner && <button type="button" className="btn" onClick={() => setDemoOpen(true)}><Icon name="barcode" size={16} /> Demo scanner</button>}
            {!scanOnly && (
              <Select value="" onChange={(e) => addProductManually(e.target.value)}>
                <option value="">+ Pick a product without scanning</option>
                {products.map((m) => <option key={m.id} value={m.id} disabled={m.stock <= 0}>{m.name} ({money(m.price)}, {m.stock} in stock)</option>)}
              </Select>
            )}
          </div>
        </div>
        {scanMsg && <div className={`scan-msg ${scanMsg.ok ? 'ok' : 'bad'}`} role="status">{scanMsg.text}</div>}
        {scanOnly && <p className="muted small">Medicines and products can only be added by scanning their barcode. Scan again to add one more.</p>}
      </section>

      <section className="card">
        <div className="card-head"><h3>Items</h3></div>
        {!productSale && <div className="row-gap wrap add-row">
          <Select value="" onChange={(e) => addService(e.target.value)}>
            <option value="">+ Add service / treatment</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({money(s.price)}{s.price_note ? `, ${s.price_note}` : ''})</option>)}
          </Select>
          <button type="button" className="btn" onClick={addCustom}>+ Other charge</button>
        </div>}

        {lines.length === 0 ? <div className="empty">{productSale ? 'No items yet. Scan a product.' : 'No items yet. Scan a product or add a service.'}</div> : (
          <div className="table-wrap">
            <table className="table lines">
              <thead><tr>
                <th>Description</th>{gstOn && <th style={{ width: 100 }}>HSN/SAC</th>}<th style={{ width: 110 }}>Qty</th>
                <th style={{ width: 120 }}>Unit price</th>{gstOn && <th style={{ width: 90 }}>GST</th>}<th className="right" style={{ width: 110 }}>Amount</th><th style={{ width: 40 }} />
              </tr></thead>
              <tbody>
                {lines.map((l) => {
                  const scanned = l.item_type === 'medicine' && scanOnly;
                  return (
                    <tr key={l.key}>
                      <td>
                        {l.item_type === 'other'
                          ? <input value={l.description} onChange={(e) => updateLine(l.key, { description: e.target.value })} placeholder="Description" required />
                          : <><span className="strong">{l.description}</span> <span className="muted small">{l.item_type === 'medicine' ? `· ${l.stock} in stock` : '· service'}</span></>}
                        {l.scan_source && <div className="small scanned-tag"><Icon name="barcode" size={12} /> {SOURCE_LABEL[l.scan_source]} · {l.barcode}</div>}
                        {l.item_type === 'medicine' && Number(l.qty) > l.stock && <div className="small warn-text">Only {l.stock} in stock</div>}
                      </td>
                      {gstOn && <td>{l.item_type === 'other'
                        ? <input value={l.hsn_sac} onChange={(e) => updateLine(l.key, { hsn_sac: e.target.value })} placeholder="Code" />
                        : <span className="mono small">{l.hsn_sac || '—'}</span>}</td>}
                      <td>{scanned
                        ? <div className="qty-scan"><button type="button" className="icon-btn" onClick={() => lessOne(l)} aria-label="One less">−</button><b>{l.qty}</b></div>
                        : <input type="number" min="1" step="1" value={l.qty} onChange={(e) => updateLine(l.key, { qty: e.target.value })} required />}</td>
                      <td><input type="number" min="0" step="0.01" value={l.unit_price} onChange={(e) => updateLine(l.key, { unit_price: e.target.value })} required /></td>
                      {gstOn && <td>{l.item_type === 'other'
                        ? <Select value={l.gst_rate} onChange={(e) => updateLine(l.key, { gst_rate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</Select>
                        : <span>{l.gst_rate}%</span>}</td>}
                      <td className="right">{money((Number(l.qty) || 0) * (Number(l.unit_price) || 0))}</td>
                      <td><button type="button" className="icon-btn" onClick={() => removeLine(l.key)} aria-label="Remove item">×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card form-grid">
          <Field label="Payment" full>
            <div className="seg" role="radiogroup" aria-label="Payment type">
              <button type="button" role="radio" aria-checked={paymentType === 'full'} className={paymentType === 'full' ? 'on' : ''} onClick={() => setPaymentType('full')}>Full payment</button>
              <button type="button" role="radio" aria-checked={paymentType === 'part'} className={paymentType === 'part' ? 'on' : ''} onClick={() => setPaymentType('part')}>Part payment</button>
            </div>
          </Field>
          {paymentType === 'part'
            ? <Field label="Paying now (₹)"><input type="number" min="0" step="0.01" max={Math.max(t.total - 0.01, 0)} value={paidNow} onChange={(e) => setPaidNow(e.target.value)} placeholder="Advance amount" /></Field>
            : <Field label="Paying now (₹)"><input value={t.total.toFixed(2)} readOnly /></Field>}
          <Field label="Payment method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank transfer</option>
            </Select>
          </Field>
          <Field label="Discount (₹)"><input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <Field label="Notes" full><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </section>

        <section className="card totals">
          <div><span>Subtotal</span><span>{money(t.subtotal)}</span></div>
          {t.discount > 0 && <div><span>Discount</span><span>− {money(t.discount)}</span></div>}
          {gstOn && <>
            <div className="muted"><span>Taxable value</span><span>{money(t.taxable)}</span></div>
            {interstate
              ? <div><span>IGST</span><span>{money(t.igst)}</span></div>
              : <><div><span>CGST</span><span>{money(t.cgst)}</span></div><div><span>SGST</span><span>{money(t.sgst)}</span></div></>}
            {cfg?.prices_include_gst && <div className="muted small"><span>Prices include GST</span><span /></div>}
          </>}
          <div className="grand"><span>Total</span><span>{money(t.total)}</span></div>
          <div><span>Paying now</span><span>{money(paying)}</span></div>
          <div className="strong"><span>Balance due</span><span>{money(Math.max(t.total - paying, 0))}</span></div>
          <ErrorNote error={error} />
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Save invoice'}</button>
        </section>
      </div>

      {demoOpen && <DemoScanner products={products} onClose={() => setDemoOpen(false)} />}
      {cameraOpen && <CameraScanner onClose={closeCamera} />}
    </form>
  );
}
