import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { STATUS_LABEL } from '../format.js';

function useEscape(onClose) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

export function Modal({ title, onClose, children, wide }) {
  useEscape(onClose);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** Side panel for record details. */
export function Drawer({ title, onClose, children, actions }) {
  useEscape(onClose);
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <div className="row-gap">{actions}<button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function Badge({ status, label }) {
  return <span className={`badge badge-${status}`}>{label || STATUS_LABEL[status] || status}</span>;
}

export function Field({ label, children, full, hint }) {
  return (
    <label className={`field ${full ? 'field-full' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="error-note" role="alert">{error}</div>;
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Loading() {
  return <div className="pad muted">Loading…</div>;
}

export function Stat({ label, value, sub, to, tone, icon }) {
  const body = (
    <>
      <div className="stat-top">
        <div className="stat-label">{label}</div>
        {icon && <span className={`stat-icon ${tone ? `stat-icon-${tone}` : ''}`} aria-hidden="true"><Icon name={icon} size={17} /></span>}
      </div>
      <div className={`stat-value ${tone ? `tone-${tone}` : ''}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </>
  );
  return to ? <Link to={to} className="card stat stat-link">{body}</Link> : <div className="card stat">{body}</div>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={`tab ${value === t.value ? 'tab-on' : ''}`} onClick={() => onChange(t.value)}>
          {t.label}{t.count != null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Horizontal bar list: one row per item, single hue, value label at the end.
 * rows: [{ key, label, value, display, sub }]
 */
export function HBars({ rows, max, unit = '' }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.key ?? r.label} className="hbar-row" title={`${r.label}: ${r.display ?? r.value}${unit}`}>
          <div className="hbar-label">{r.label}{r.sub && <span className="muted small"> · {r.sub}</span>}</div>
          <div className="hbar-track"><div className="hbar" style={{ width: `${Math.max(1, (r.value / top) * 100)}%` }} /></div>
          <div className="hbar-value">{r.display ?? r.value}{unit}</div>
        </div>
      ))}
    </div>
  );
}

/** Controlled-form helper: const bind = bindTo(form, setForm); <input {...bind('name')} /> */
export function bindTo(form, setForm) {
  return (key) => ({
    value: form[key] ?? '',
    onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })),
  });
}

/** Print-friendly page header with clinic details (shown only when printing). */
export function PrintHeader({ title }) {
  return (
    <div className="print-only print-head">
      <div className="strong big">Bonitaa Skin &amp; Hair Clinic</div>
      <div className="muted small">{title}</div>
    </div>
  );
}
