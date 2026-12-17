import { useCallback, useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { fmtDate, fmtDateTime, money, todayStr } from '../format.js';
import { Empty, ErrorNote, Field, Loading, Modal, Tabs, bindTo } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Barcode from '../components/Barcode.jsx';
import { inNativeApp, listenForScannerGun, onScan, scanWithAppCamera } from '../scanner.js';
import Select from '../components/Select.jsx';

const KINDS = { product: 'Retail product', consumable: 'Clinic consumable', medicine: 'Medicine' };
const EMPTY = { name: '', kind: 'product', category: '', barcode: '', unit: 'unit', stock: 0, reorder_level: 10, price: '', expiry_date: '', supplier: '', hsn: '', gst_rate: '' };
const MOVE_LABEL = { in: 'Received', out: 'Used / issued', sale: 'Sold', return: 'Returned', adjust: 'Adjustment' };

function MedicineForm({ med, initial, scan, onClose, onSaved }) {
  const [form, setForm] = useState(med ? { ...EMPTY, ...med } : { ...EMPTY, ...initial });
  const [error, setError] = useState('');
  const bind = bindTo(form, setForm);
  const submit = async (e) => {
    e.preventDefault();
    try {
      const body = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, form[k]]));
      if (med) delete body.stock; // stock changes go through "Stock"
      if (scan) Object.assign(body, { scan_source: scan.source, scanned_barcode: scan.code });
      onSaved(med ? await api.put(`/medicines/${med.id}`, body) : await api.post('/medicines', body));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={med ? 'Edit item' : 'Add item'} onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        {initial?.barcode && <div className="field-full muted small">New barcode scanned: <code className="code">{initial.barcode}</code>. Fill in the product details; the pack's own barcode is saved, so the next scan finds it.</div>}
        <Field label="Name *" full><input {...bind('name')} required autoFocus /></Field>
        <Field label="Type"><Select {...bind('kind')}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Category"><input {...bind('category')} placeholder="Serum, Sunscreen, Laser consumable…" /></Field>
        <Field label="Barcode" hint="Scan the product’s barcode here, or leave empty to create one"><input {...bind('barcode')} /></Field>
        <Field label="Unit"><input {...bind('unit')} placeholder="bottle, tube, vial, pack" /></Field>
        <Field label="Selling price (₹) *"><input type="number" min="0" step="0.01" {...bind('price')} required /></Field>
        <Field label="HSN code" hint="Leave empty for the default of this type"><input {...bind('hsn')} /></Field>
        <Field label="GST rate"><Select {...bind('gst_rate')}><option value="">Default for this type</option>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>
        {!med && <Field label="Opening stock" hint={scan ? 'Packs in hand right now' : 'Staff add stock by scanning packs at the Scan station'}><input type="number" min="0" step="1" {...bind('stock')} /></Field>}
        <Field label="Reorder level"><input type="number" min="0" step="1" {...bind('reorder_level')} /></Field>
        <Field label="Expiry date"><input type="date" {...bind('expiry_date')} /></Field>
        <Field label="Supplier"><input {...bind('supplier')} /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustForm({ med, onClose, onSaved, canReceive }) {
  const [mode, setMode] = useState(canReceive ? 'in' : 'out');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      const n = Math.abs(Math.trunc(Number(qty)));
      onSaved(await api.post(`/medicines/${med.id}/adjust`, { qty: mode === 'in' ? n : -n, type: mode, note }));
      onClose();
    } catch (err) { setError(err.message); }
  };
  return (
    <Modal title={`Stock: ${med.name}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="field-full muted">Current stock: <b>{med.stock} {med.unit}</b>{!canReceive && <div className="small">New packs are added by scanning them at the Scan station.</div>}</div>
        <Field label="Type">
          <Select value={mode} onChange={(e) => setMode(e.target.value)}>
            {canReceive && <option value="in">Stock received / correction (+)</option>}
            <option value="out">Used in treatment / issued (−)</option>
            <option value="adjust">Damaged / expired / count correction (−)</option>
          </Select>
        </Field>
        <Field label="Quantity"><input type="number" min="1" step="1" value={qty} onChange={(e) => setQty(e.target.value)} required autoFocus /></Field>
        <Field label="Note" full><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Invoice no., patient, reason…" /></Field>
        <div className="field-full"><ErrorNote error={error} /></div>
        <div className="form-actions field-full">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Update stock</button>
        </div>
      </form>
    </Modal>
  );
}

function Labels({ items, onClose }) {
  const [copies, setCopies] = useState(2);
  return (
    <Modal title="Print barcode labels" onClose={onClose} wide>
      <div className="row-gap no-print" style={{ marginBottom: 10 }}>
        <label className="row-gap small">Copies of each <input type="number" min="1" max="50" value={copies} onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))} style={{ width: 70 }} /></label>
        <button className="btn btn-primary btn-sm" onClick={() => window.print()}><Icon name="print" size={14} /> Print</button>
      </div>
      <div className="label-sheet print-area">
        {items.flatMap((m) => Array.from({ length: copies }, (_, i) => (
          <div key={`${m.id}-${i}`} className="label">
            <div className="label-name">{m.name}</div>
            <Barcode value={m.barcode} height={40} module={1.3} />
            <div className="label-price">{money(m.price)}</div>
          </div>
        )))}
      </div>
    </Modal>
  );
}

/** Scan station: works with any USB/Bluetooth scanner (they type the code + Enter) and, where the browser supports it, the camera. */
function ScanStation({ canReceive }) {
  const { isSuper } = useAuth();
  const input = useRef(null);
  const video = useRef(null);
  const [code, setCode] = useState('');
  const [item, setItem] = useState(null);
  const [qty, setQty] = useState(1);
  const [log, setLog] = useState([]);
  const [error, setError] = useState('');
  const [camera, setCamera] = useState(false);
  const [unknown, setUnknown] = useState(''); // a scanned barcode that is not in the stock list yet
  const [lastScan, setLastScan] = useState(null); // { code, source }: how the current item was found
  const [adding, setAdding] = useState(false);
  const cameraSupported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const lookup = useCallback(async (c, source = 'typed') => {
    setError('');
    setUnknown('');
    setLastScan({ code: c.trim(), source });
    try { setItem(await api.get(`/medicines/barcode/${encodeURIComponent(c.trim())}`)); setQty(1); } catch (e) {
      setItem(null);
      if (/^No item with barcode/.test(e.message)) setUnknown(c.trim()); else setError(e.message);
    }
    setCode('');
  }, []);

  useEffect(() => { input.current?.focus(); }, [item]);

  // Scanner gun and the app camera; a code typed by hand is marked 'typed' and cannot receive stock.
  useEffect(() => {
    const stopGun = listenForScannerGun();
    const off = onScan((c, source) => lookup(c, source));
    return () => { stopGun(); off(); };
  }, [lookup]);

  useEffect(() => {
    if (!camera) return undefined;
    let stream; let timer; let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new window.BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'qr_code'] });
        const tick = async () => {
          if (stopped) return;
          const found = await detector.detect(video.current).catch(() => []);
          if (found[0]) { lookup(found[0].rawValue, 'camera'); setCamera(false); return; }
          timer = setTimeout(tick, 300);
        };
        tick();
      } catch (e) { setError(`Camera: ${e.message}`); setCamera(false); }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camera, lookup]);

  const move = async (type) => {
    setError('');
    const n = Math.max(1, Math.trunc(Number(qty)) || 1);
    try {
      const scanned = lastScan && lastScan.code.toLowerCase() === String(item.barcode).toLowerCase() ? lastScan : null;
      const updated = await api.post(`/medicines/${item.id}/adjust`, { qty: type === 'in' ? n : -n, type, note: 'Scan station',
        scan_source: scanned?.source, scanned_barcode: scanned?.code });
      setLog([{ at: new Date(), name: item.name, type, n, stock: updated.stock }, ...log].slice(0, 12));
      setItem(updated);
    } catch (e) { setError(e.message); }
  };

  return (
    <div className="grid-2">
      <section className="card stack">
        <h3>Scan an item</h3>
        <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) lookup(code); }} className="row-gap">
          <div className="search grow"><Icon name="barcode" size={18} /><input ref={input} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan with the scanner, or type the code and press Enter" /></div>
          {inNativeApp
            ? <button type="button" className="btn" onClick={scanWithAppCamera}>Use camera</button>
            : cameraSupported && <button type="button" className="btn" onClick={() => setCamera(!camera)}>{camera ? 'Stop camera' : 'Use camera'}</button>}
        </form>
        {camera && <video ref={video} className="scan-video" muted playsInline />}
        <ErrorNote error={error} />
        {unknown && (
          <div className="scan-item">
            <div className="strong">New barcode: <code className="code">{unknown}</code></div>
            <div className="muted small">This pack is not in the stock list yet.</div>
            {canReceive
              ? <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add as a new product</button>
              : <div className="muted small" style={{ marginTop: 6 }}>Ask the pharmacist or manager to add it.</div>}
          </div>
        )}
        {adding && <MedicineForm initial={{ barcode: unknown }} scan={lastScan} onClose={() => setAdding(false)} onSaved={(m) => { setUnknown(''); setItem(m); setQty(1); }} />}
        {item ? (
          <div className="scan-item">
            <div className="row-gap" style={{ justifyContent: 'space-between' }}>
              <div><div className="strong big">{item.name}</div><div className="muted small">{KINDS[item.kind]} · {item.category} · {money(item.price)}</div></div>
              <div className="right"><div className={`stat-value ${item.stock <= item.reorder_level ? 'tone-warn' : ''}`}>{item.stock}</div><div className="muted small">{item.unit} in stock</div></div>
            </div>
            <div className="row-gap wrap" style={{ marginTop: 12 }}>
              <input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} style={{ width: 80 }} aria-label="Quantity" />
              {canReceive && <button className="btn btn-primary" onClick={() => move('in')}>+ Stock in</button>}
              {lastScan?.source === 'typed' && canReceive && !isSuper && <span className="muted small">Typed code: scan the pack to receive stock</span>}
              <button className="btn" onClick={() => move('out')}>− Use / issue</button>
              <button className="btn btn-danger-text" onClick={() => move('adjust')}>− Damaged</button>
            </div>
          </div>
        ) : !unknown && <div className="muted small">Every product that comes into the clinic is scanned in here, with the scanner or camera. Only scanned-in stock can be billed. A pack that is not in the stock list yet can be added straight from here.</div>}
      </section>
      <section className="card">
        <h3>This session</h3>
        {log.length === 0 ? <Empty>No scans yet.</Empty> : (
          <ul className="list">
            {log.map((l, i) => (
              <li key={i} className="list-row">
                <span className={`chip-static ${l.type === 'in' ? 'chip-gold' : ''}`}>{l.type === 'in' ? '+' : '−'}{l.n}</span>
                <span className="grow">{l.name}</span>
                <span className="muted small">now {l.stock} · {l.at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Movements() {
  const list = useApi('/medicines/movements');
  if (!list.data) return <Loading />;
  return (
    <section className="card flush">
      {list.data.length === 0 ? <Empty>No stock movements yet.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>When</th><th>Item</th><th>Type</th><th className="num">Qty</th><th>By</th><th>Ref / note</th></tr></thead>
            <tbody>
              {list.data.map((m) => (
                <tr key={m.id}>
                  <td className="nowrap">{fmtDateTime(m.created_at)}</td>
                  <td className="strong">{m.item_name}</td>
                  <td>{MOVE_LABEL[m.type] || m.type}</td>
                  <td className={`num ${m.qty > 0 ? 'good-text' : ''}`}>{m.qty > 0 ? `+${m.qty}` : m.qty} <span className="muted small">{m.unit}</span></td>
                  <td>{m.user_name || '—'}</td>
                  <td className="small">{[m.ref, m.note].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Inventory() {
  const { can, isSuper } = useAuth();
  const [tab, setTab] = useState('stock');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [selected, setSelected] = useState([]);
  const editable = can('pharmacist', 'manager');
  const canMove = can('pharmacist', 'manager', 'doctor', 'staff', 'receptionist');

  const load = useCallback(() => {
    api.get(`/medicines${qs({ q, kind, low: lowOnly ? 1 : '' })}`).then(setRows).catch((e) => setError(e.message));
  }, [q, kind, lowOnly]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const remove = async (m) => {
    if (!confirm(`Delete ${m.name}?`)) return;
    try { await api.del(`/medicines/${m.id}`); load(); } catch (e) { setError(e.message); }
  };
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const soon = (() => { const d = new Date(); d.setDate(d.getDate() + 60); return d.toISOString().slice(0, 10); })();
  const t = todayStr();
  const stockValue = (rows || []).reduce((s, m) => s + m.stock * m.price, 0);

  return (
    <div className="stack">
      <div className="toolbar">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'stock', label: 'Stock' }, ...(canMove ? [{ value: 'scan', label: 'Scan station' }] : []), { value: 'moves', label: 'Stock movements' }]} />
        {tab === 'stock' && (
          <div className="row-gap">
            {selected.length > 0 && <button className="btn" onClick={() => setModal({ type: 'labels' })}><Icon name="print" size={18} /> Labels ({selected.length})</button>}
            {editable && <button className="btn btn-primary" onClick={() => setModal({ type: 'new' })}><Icon name="plus" size={18} /> Add item</button>}
          </div>
        )}
      </div>
      <ErrorNote error={error} />

      {tab === 'scan' && <ScanStation canReceive={editable} />}
      {tab === 'moves' && <Movements />}
      {tab === 'stock' && (
        <>
          <div className="row-gap wrap">
            <div className="search">
              <Icon name="search" size={18} />
              <input placeholder="Search name, category or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}>
              <option value="">All types</option>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <label className="check"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>
          </div>
          <div className="card flush">
            <div className="pad card-head"><h3>{rows?.length ?? 0} items</h3><span className="muted small">Stock value at selling price: <b>{money(stockValue)}</b></span></div>
            {!rows ? <Loading /> : rows.length === 0 ? <Empty>No items found.</Empty> : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th><input type="checkbox" aria-label="Select all for labels" checked={selected.length === rows.length} onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])} /></th>
                      <th>Name</th><th>Type</th><th>Barcode</th><th className="right">Stock</th><th className="right">Price</th><th className="right">GST</th><th>Expiry</th>{canMove && <th className="right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((m) => {
                      const low = m.stock <= m.reorder_level;
                      const expired = m.expiry_date && m.expiry_date < t;
                      const expSoon = m.expiry_date && !expired && m.expiry_date <= soon;
                      return (
                        <tr key={m.id}>
                          <td><input type="checkbox" aria-label={`Select ${m.name}`} checked={selected.includes(m.id)} onChange={() => toggle(m.id)} /></td>
                          <td><div className="strong">{m.name}</div><div className="muted small">{m.category}{m.supplier && ` · ${m.supplier}`}</div></td>
                          <td className="small">{KINDS[m.kind] || m.kind}</td>
                          <td><code className="code small">{m.barcode}</code></td>
                          <td className="right nowrap">
                            <span className={low ? 'warn-text strong' : ''}>{m.stock}</span> <span className="muted small">{m.unit}</span>
                            {low && <div className="small warn-text">Reorder (≤ {m.reorder_level})</div>}
                          </td>
                          <td className="right">{money(m.price)}</td>
                          <td className="right">{m.gst_rate ?? 0}%</td>
                          <td className="nowrap">
                            {fmtDate(m.expiry_date)}
                            {expired && <div className="small crit-text">Expired</div>}
                            {expSoon && <div className="small warn-text">Expiring soon</div>}
                          </td>
                          {canMove && (
                            <td className="right">
                              <div className="actions">
                                <button className="btn btn-sm" onClick={() => setModal({ type: 'adjust', med: m })}>Stock</button>
                                {editable && <button className="btn btn-sm" onClick={() => setModal({ type: 'edit', med: m })}>Edit</button>}
                                {can() && <button className="btn btn-sm btn-danger-text" onClick={() => remove(m)}>Delete</button>}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {modal?.type === 'new' && <MedicineForm onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'edit' && <MedicineForm med={modal.med} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'adjust' && <AdjustForm med={modal.med} canReceive={isSuper} onClose={() => setModal(null)} onSaved={load} />}
      {modal?.type === 'labels' && <Labels items={rows.filter((r) => selected.includes(r.id))} onClose={() => setModal(null)} />}
    </div>
  );
}
