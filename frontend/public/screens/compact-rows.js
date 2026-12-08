/* VOXORA phone/tablet expandable rows.
 * Shared, delegated accordion: one row open at a time, button semantics + aria-expanded.
 * The row markup is only *visually* collapsed below 1024px (see voxora-ui.css);
 * on desktop the details are always visible and the toggle button is hidden.
 */
(() => {
  'use strict';

  const setOpen = (row, open) => {
    row.classList.toggle('is-open', open);
    const btn = row.querySelector('.voxora-row-toggle');
    if (btn) btn.setAttribute('aria-expanded', String(open));
  };

  document.addEventListener('click', event => {
    const btn = event.target.closest && event.target.closest('.voxora-row-toggle');
    if (!btn) return;
    const row = btn.closest('.voxora-row');
    if (!row) return;
    const willOpen = !row.classList.contains('is-open');
    document.querySelectorAll('.voxora-row.is-open').forEach(r => setOpen(r, false));
    if (willOpen) {
      setOpen(row, true);
      window.voxoraOpenRowKey = row.dataset.rowKey || null;
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else {
      window.voxoraOpenRowKey = null;
    }
  });

  const initials = name =>
    String(name || '')
      .split(/\s+/)
      .map(part => part[0] || '')
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'V';

  let uid = 0;
  /* Build one collapsed row. `detailNodes` are appended inside the expandable panel. */
  function makeRow({ key, name, subtitle, detailNodes }) {
    const row = document.createElement('div');
    row.className = 'voxora-row';
    row.dataset.rowKey = key;

    const id = `voxora-row-panel-${++uid}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voxora-row-toggle';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', id);

    const avatar = document.createElement('span');
    avatar.className = 'voxora-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = initials(name);

    const text = document.createElement('span');
    text.className = 'voxora-row-text';
    const n = document.createElement('span');
    n.className = 'voxora-row-name';
    n.textContent = name;
    const s = document.createElement('span');
    s.className = 'voxora-row-sub';
    s.textContent = subtitle || '';
    text.append(n, s);

    const chev = document.createElement('span');
    chev.className = 'material-symbols-outlined voxora-chevron';
    chev.setAttribute('aria-hidden', 'true');
    chev.textContent = 'expand_more';

    btn.append(avatar, text, chev);

    const panel = document.createElement('div');
    panel.className = 'voxora-row-details';
    panel.id = id;
    detailNodes.forEach(node => panel.appendChild(node));

    row.append(btn, panel);
    if (window.voxoraOpenRowKey === key) {
      row.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
    }
    return row;
  }

  window.voxoraRows = { makeRow, initials, setOpen };
})();
