/**
 * Phone layout for data tables: CSS turns each row of a `.table` into a card (see styles.css,
 * "tables as cards on phones"). For that, every cell needs its column name, so this copies the
 * header text into a `data-label` on each cell. It watches the page, so tables that load or
 * change later are labelled too. Tables with inputs (`.lines`) keep the normal layout.
 */
function labelTable(table) {
  const heads = [...(table.tHead?.rows[0]?.cells || [])];
  if (!heads.length) return;
  // Column index → header text, honouring colSpan.
  const names = [];
  for (const th of heads) for (let i = 0; i < (th.colSpan || 1); i += 1) names.push(th.textContent.trim());
  for (const body of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const row of body.rows) {
      let col = 0;
      for (const cell of row.cells) {
        const label = names[col] || '';
        if (cell.dataset.label !== label) cell.dataset.label = label;
        col += cell.colSpan || 1;
      }
    }
  }
}

let queued = false;
function labelAll() {
  queued = false;
  document.querySelectorAll('table.table:not(.lines)').forEach(labelTable);
}

export function setupTableCards() {
  if (typeof MutationObserver === 'undefined') return;
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(labelAll); } };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
}
