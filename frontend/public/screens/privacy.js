/* VOXORA Smart Call Privacy screen. Single owner of privacy UI. */
(() => {
  'use strict';
  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = localStorage.getItem('voxora_access_token');
  if (!token) {
    window.voxoraNavigate?.('/authentication');
    return;
  }

  const MODES = ['priority_emergency', 'allow_all', 'emergency_only'];
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  async function call(path, options = {}) {
    const r = await fetch(`${API}${path}`, { ...options, headers });
    if (r.status === 401) {
      window.voxoraClearSession?.();
      window.voxoraNavigate?.('/authentication');
      throw new Error('Session expired. Please sign in again.');
    }
    if (!r.ok) throw new Error(`Request failed (${r.status})`);
    return r.status === 204 ? null : r.json();
  }

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  document.addEventListener('DOMContentLoaded', async () => {
    const prefsApi = window.VoxoraPrefs;
    const prefs = prefsApi ? (prefsApi.get() || await prefsApi.load()) : null;

    setupAvailability(prefsApi);
    setupSilentSwitch(prefsApi);
    setupHideBusyLabel(prefsApi);
    addLimitationNote();
    loadContacts();
    if (!prefs) return;
  });

  function setupAvailability(prefsApi) {
    const radios = [...document.querySelectorAll('input[type="radio"][name="availability"]')];
    radios.forEach((r, i) => { r.value = MODES[i]; });

    const paintRadios = activeMode => {
      radios.forEach(r => {
        const checked = r.value === activeMode;
        r.checked = checked;
        const label = r.closest('label');
        if (label) {
          label.classList.toggle('border-light-primary', checked);
          label.classList.toggle('dark:border-dark-primary', checked);
          label.classList.toggle('border-2', checked);
          label.classList.toggle('border-light-outline-variant', !checked);
          label.classList.toggle('dark:border-dark-outline-variant', !checked);
        }
      });
    };

    paintRadios(prefsApi?.get()?.availability_mode || 'allow_all');
    prefsApi?.onChange(p => paintRadios(p.availability_mode));

    radios.forEach(radio => radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      const previous = prefsApi.get()?.availability_mode;
      paintRadios(radio.value);
      const ok = await prefsApi.save({ availability_mode: radio.value }, 'Availability saved to your account.');
      if (!ok) paintRadios(previous);
    }));
  }

  function paintSwitch(sw, on) {
    sw.setAttribute('aria-checked', String(on));
    sw.classList.toggle('bg-light-primary', on);
    sw.classList.toggle('dark:bg-dark-primary', on);
    sw.classList.toggle('bg-light-surface-container-highest', !on);
    sw.classList.toggle('dark:bg-dark-surface-container-highest', !on);
    sw.classList.toggle('border', !on);
    sw.classList.toggle('border-light-outline-variant', !on);
    sw.classList.toggle('dark:border-dark-outline-variant', !on);

    const thumb = sw.querySelector('span');
    if (thumb) {
      thumb.classList.toggle('translate-x-6', on);
      thumb.classList.toggle('translate-x-1', !on);
      thumb.classList.toggle('bg-light-on-primary', on);
      thumb.classList.toggle('dark:bg-dark-on-primary', on);
      thumb.classList.toggle('bg-light-on-surface-variant', !on);
      thumb.classList.toggle('dark:bg-dark-on-surface-variant', !on);
    }
  }

  function setupSilentSwitch(prefsApi) {
    const sw = document.querySelector('[role="switch"][aria-label="Toggle silent notification mode"]');
    if (!sw) return;
    paintSwitch(sw, Boolean(prefsApi?.get()?.silent_mode));
    prefsApi?.onChange(p => paintSwitch(sw, p.silent_mode));
    sw.addEventListener('click', async () => {
      const next = sw.getAttribute('aria-checked') !== 'true';
      paintSwitch(sw, next);
      if (!(await prefsApi.save({ silent_mode: next }, 'Silent mode saved to your account.'))) {
        paintSwitch(sw, !next);
      }
    });
    const hint = sw.parentElement?.querySelectorAll('p')[1];
    if (hint) {
      hint.textContent = 'Incoming calls from non-priority callers appear without a ringtone. You can still accept or reject them.';
    }
  }

  function setupHideBusyLabel(prefsApi) {
    const badge = document.getElementById('privacy-hide-busy-badge') ||
      [...document.querySelectorAll('span')].find(s => ['Enabled', 'Disabled'].includes(s.textContent.trim()));
    const paint = p => {
      if (!badge || !p) return;
      const on = Boolean(p.hide_busy_status);
      badge.textContent = on ? 'Enabled' : 'Disabled';
      badge.classList.toggle('bg-light-primary', on);
      badge.classList.toggle('dark:bg-dark-primary', on);
      badge.classList.toggle('text-light-on-primary', on);
      badge.classList.toggle('dark:text-dark-on-primary', on);
      badge.classList.toggle('bg-light-surface-container-highest', !on);
      badge.classList.toggle('dark:bg-dark-surface-container-highest', !on);
    };
    paint(prefsApi?.get());
    prefsApi?.onChange(paint);
  }

  function addLimitationNote() {
    const section = [...document.querySelectorAll('section')]
      .find(s => s.querySelector('h2')?.textContent.trim() === 'Priority & Emergency Contacts');
    if (!section || document.getElementById('voxora-privacy-note')) return;
    const note = el('p', 'mt-4 text-xs leading-relaxed opacity-70',
      'These rules are enforced by the VOXORA server for VOXORA browser calls only. They cannot control normal SIM/cellular calls or other calling apps. ' +
      'Calls held back by your availability rule still arrive silently so you can accept or reject them.');
    note.id = 'voxora-privacy-note';
    section.appendChild(note);
  }

  function loadContacts() {
    const section = [...document.querySelectorAll('section')]
      .find(s => s.querySelector('h2')?.textContent.trim() === 'Priority & Emergency Contacts');
    if (!section) return console.error('VOXORA Privacy: contacts section not found.');
    const grid = section.querySelector('.grid');
    const count = section.querySelector('span.font-label.text-label-md');
    if (!grid) return;

    const show = text => {
      grid.replaceChildren(el('p', 'col-span-full py-6 text-center text-sm opacity-70', text));
    };
    show('Loading your contacts…');

    async function refresh() {
      try {
        const contacts = await call('/api/contacts');
        const flagged = contacts.filter(c => c.priority || c.emergency);
        if (count) count.textContent = `${flagged.length} Active`;
        grid.replaceChildren();
        if (!contacts.length) {
          return show('You have no contacts yet. Add contacts first, then mark them Priority or Emergency here.');
        }
        if (!flagged.length) {
          show('No priority or emergency contacts yet. Use the selector below to designate some.');
        }
        flagged.forEach(c => grid.appendChild(card(c)));
        grid.appendChild(addPicker(contacts.filter(c => !c.priority && !c.emergency)));
      } catch (e) {
        console.error('VOXORA privacy contacts:', e);
        show('Could not load your contacts. Please refresh the page.');
      }
    }

    async function toggleContactFlag(contact, field) {
      if (!contact) return;
      try {
        await call(`/api/contacts/${contact.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: contact.name,
            category: contact.category,
            favorite: contact.favorite,
            priority: contact.priority,
            emergency: contact.emergency,
            [field]: !contact[field],
          }),
        });
        await refresh();
      } catch (e) {
        window.VoxoraPrefs?.toast(e.message, true);
      }
    }

    function card(c) {
      const wrap = el('div', 'p-gutter-md rounded-md bg-light-surface-container-low dark:bg-dark-surface-container flex flex-wrap items-center justify-between gap-gutter-sm');
      const d = el('div', 'min-w-0');
      d.append(
        el('p', 'font-label text-label-lg truncate', c.name),
        el('p', 'font-body text-body-sm opacity-70', `${c.category || 'Other'} · ${c.voxora_id}`)
      );
      const actions = el('div', 'flex gap-2');
      [['priority', 'Priority'], ['emergency', 'Emergency']].forEach(([field, label]) => {
        const b = el('button', 'px-2.5 py-1 rounded-full font-label text-label-sm border border-light-outline-variant dark:border-dark-outline-variant', label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(Boolean(c[field])));
        b.setAttribute('aria-label', `${label} contact: ${c.name}`);
        if (c[field]) b.classList.add('bg-light-primary', 'dark:bg-dark-primary', 'text-light-on-primary', 'dark:text-dark-on-primary');
        b.addEventListener('click', () => toggleContactFlag(c, field));
        actions.appendChild(b);
      });
      wrap.append(d, actions);
      return wrap;
    }

    function addPicker(rest) {
      const wrap = el('div', 'col-span-full flex flex-wrap items-center gap-2 pt-2');
      if (!rest.length) return wrap;
      const sel = el('select', 'rounded-md px-3 py-2 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md');
      sel.setAttribute('aria-label', 'Contact to designate');
      rest.forEach(c => {
        const opt = el('option', '', `${c.name} (${c.voxora_id})`);
        opt.value = String(c.id);
        sel.appendChild(opt);
      });
      const mk = (label, field) => {
        const b = el('button', 'px-3 py-2 rounded-md font-label text-label-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary', label);
        b.type = 'button';
        b.addEventListener('click', () => {
          const chosen = rest.find(c => String(c.id) === sel.value);
          toggleContactFlag(chosen, field);
        });
        return b;
      };
      wrap.append(sel, mk('Mark Priority', 'priority'), mk('Mark Emergency', 'emergency'));
      return wrap;
    }

    refresh();
  }
})();
