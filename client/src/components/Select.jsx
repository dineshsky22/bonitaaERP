import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Drop-in replacement for <select> with an ERP-styled list (the browser's own list cannot be styled).
 * Same usage: <Select value onChange={(e) => e.target.value}> with <option> / <optgroup> children.
 * A hidden native <select> stays in the form, so `required` validation and form posts work as before.
 * Keyboard: Enter / Space / ↓ opens, ↑ ↓ move, Enter picks, Esc closes, letters jump to an option.
 */

/** Flatten <option> and <optgroup> children (also inside arrays / fragments) into a list. */
function readOptions(children, group = null, out = []) {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    if (c.type === 'optgroup') readOptions(c.props.children, c.props.label, out);
    else if (c.type === 'option') {
      const label = Children.toArray(c.props.children).join('');
      out.push({ value: String(c.props.value ?? label), label, disabled: !!c.props.disabled, group });
    } else if (c.props?.children) readOptions(c.props.children, group, out);
  });
  return out;
}

export default function Select({ value: valueProp, defaultValue, onChange, children, disabled, required, name, id, className = '', style, 'aria-label': ariaLabel, title, autoFocus }) {
  // Works controlled (value) or uncontrolled (defaultValue), like <select>.
  const [inner, setInner] = useState(defaultValue ?? '');
  const value = valueProp !== undefined ? valueProp : inner;
  const options = readOptions(children);
  const current = options.find((o) => o.value === String(value ?? '')) || (value == null || value === '' ? options.find((o) => o.value === '') : null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  // Grey only real prompts ("Select patient"), not choices like "All invoices" that also have an empty value.
  const isPrompt = (o) => !!o && o.value === '' && (o.disabled || /^(select|choose|pick|-|—)/i.test(o.label));

  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const sheet = window.innerWidth <= 600;
    const below = window.innerHeight - r.bottom;
    const up = !sheet && below < 260 && r.top > below;
    const fieldLabel = btn.current.closest('label')?.querySelector(':scope > span')?.textContent?.replace(/\s*\*\s*$/, '');
    setPos({ sheet, heading: ariaLabel || fieldLabel || title || 'Choose', left: r.left, width: r.width, top: up ? undefined : r.bottom + 6, bottom: up ? window.innerHeight - r.top + 6 : undefined, max: Math.max(160, (up ? r.top : below) - 16) });
  };
  const show = () => {
    if (disabled) return;
    place();
    setActive(Math.max(0, options.indexOf(current)));
    setOpen(true);
  };
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus(); };
  const pick = (o) => {
    if (!o || o.disabled) return;
    close();
    if (valueProp === undefined) setInner(o.value);
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value, name, id }, currentTarget: { value: o.value, name, id } });
  };

  // Close on outside tap, window resize, or page scroll (scrolling inside the list is fine).
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!btn.current?.contains(e.target) && !list.current?.contains(e.target)) close(false); };
    const scroll = (e) => { if (!list.current?.contains(e.target) && !pos?.sheet) close(false); };
    const resize = () => close(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', resize); };
  }, [open, pos?.sheet]);

  // Keep the highlighted option in view.
  useLayoutEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const move = (step) => {
    const at = enabled.indexOf(active);
    const next = enabled[Math.min(enabled.length - 1, Math.max(0, at + step))];
    setActive(next ?? enabled[0]);
  };
  const onKey = (e) => {
    if (disabled) return;
    if (!open) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(enabled[0]); }
    else if (e.key === 'End') { e.preventDefault(); setActive(enabled[enabled.length - 1]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(options[active]); }
    else if (e.key === 'Tab') close(false);
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = enabled.find((i) => options[i].label.toLowerCase().startsWith(typed.current.text));
      if (hit != null) setActive(hit);
    }
  };

  let lastGroup = null;
  const items = options.map((o, i) => {
    const head = o.group && o.group !== lastGroup ? <li key={`g-${o.group}`} className="sel-group" role="presentation">{o.group}</li> : null;
    lastGroup = o.group;
    const selected = o === current;
    return [head,
      <li key={`${i}-${o.value}`} data-i={i} id={`${listId}-${i}`} role="option" aria-selected={selected} aria-disabled={o.disabled || undefined}
        className={`sel-opt ${selected ? 'is-selected' : ''} ${i === active ? 'is-active' : ''} ${o.disabled ? 'is-disabled' : ''} ${isPrompt(o) ? 'is-empty' : ''}`}
        onPointerEnter={() => !o.disabled && setActive(i)} onClick={() => pick(o)}>
        <span className="sel-opt-label">{o.label || '—'}</span>
        {selected && <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </li>];
  });

  return (
    <span className={`sel ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`} style={style}>
      <button type="button" ref={btn} id={id} className="sel-btn" disabled={disabled} title={title} autoFocus={autoFocus}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-label={ariaLabel}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={onKey}>
        <span className={`sel-value ${!current || isPrompt(current) ? 'is-placeholder' : ''}`}>{current?.label || options[0]?.label || ''}</span>
        <svg className="sel-chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {/* Hidden native select: keeps `required` checks and form data working. */}
      <select className="sel-native" tabIndex={-1} aria-hidden="true" name={name} required={required} disabled={disabled}
        value={value ?? ''} onChange={() => {}} onInvalid={() => btn.current?.focus()}>
        {children}
      </select>
      {open && pos && createPortal(
        <>
          {pos.sheet && <div className="sel-backdrop" onPointerDown={() => close(false)} />}
          <ul ref={list} id={listId} role="listbox" aria-label={ariaLabel} className={`sel-list ${pos.sheet ? 'sel-sheet' : ''}`} onKeyDown={onKey}
            style={pos.sheet ? undefined : { left: pos.left, width: Math.max(pos.width, 180), top: pos.top, bottom: pos.bottom, maxHeight: Math.min(320, pos.max) }}>
            {pos.sheet && <li className="sel-sheet-head" role="presentation"><span className="sel-grip" /><b>{pos.heading}</b></li>}
            {items}
          </ul>
        </>,
        document.body,
      )}
    </span>
  );
}
