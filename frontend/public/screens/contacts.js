(() => {
  'use strict';

  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = () => localStorage.getItem('voxora_access_token');
  const STORAGE_KEY = 'voxora_contacts_v1';

  const panel = document.getElementById('add-contact-panel');
  const panelTitle = panel?.querySelector('h2');
  const form = panel?.querySelector('form');
  const grid = document.getElementById('contacts-grid');
  const loading = document.getElementById('contacts-loading');
  const empty = document.getElementById('contacts-empty');
  const search = document.getElementById('contact-search');

  if (!panel || !form || !grid || !loading || !empty || !search) {
    console.error('VOXORA Contacts: required HTML elements are missing.');
    return;
  }

  const template = grid.firstElementChild?.cloneNode(true);
  if (!template) {
    console.error('VOXORA Contacts: contact card template is missing.');
    return;
  }

  grid.replaceChildren();

  let contacts = [];
  let activeCategory = 'All';
  let editingId = null;
  let busy = false;

  function toast(message, isError = false) {
    let box = document.getElementById('voxora-contact-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'voxora-contact-toast';
      box.setAttribute('role', 'status');
      box.className = 'fixed top-5 right-5 z-50 rounded-lg px-5 py-3 text-white shadow-lg text-sm';
      document.body.appendChild(box);
    }
    box.style.background = isError ? '#b91c1c' : '#1c50d4';
    box.textContent = message;
    box.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => box.classList.add('hidden'), 3200);
  }

  function redirectToAuth() {
    window.voxoraClearSession?.();
    if (typeof window.voxoraNavigate === 'function') {
      window.voxoraNavigate('/authentication');
    } else {
      window.top.location.href = '/authentication';
    }
  }

  async function api(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token()}`,
        ...(options.headers || {}),
      },
    });

    if (response.status === 401) {
      redirectToAuth();
      throw new Error('Your session expired. Please sign in again.');
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const data = await response.json();
        message = data.detail || message;
      } catch {}
      throw new Error(message);
    }

    if (response.status === 204) return null;
    return response.json();
  }

  function setBusy(value) {
    busy = value;
    const button = form.querySelector('button[type="submit"]');
    if (button) {
      button.disabled = value;
      button.classList.toggle('opacity-50', value);
      button.classList.toggle('cursor-not-allowed', value);
    }
  }

  function showLoading(value) {
    if (loading) loading.classList.toggle('hidden', !value);
    grid.classList.toggle('hidden', value);
  }

  function resetFormState() {
    editingId = null;
    form.reset();
    const handle = document.getElementById('new-handle');
    if (handle) handle.disabled = false;
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Save Contact';
    if (panelTitle) panelTitle.textContent = 'New Contact';
  }

  function saveLegacy(remaining) {
    if (remaining.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  async function migrateLegacyContacts() {
    let legacy = [];
    try {
      legacy = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(legacy)) legacy = [];
    } catch {
      legacy = [];
    }
    if (!legacy.length) return;

    const remaining = [];
    let migrated = 0;

    for (const old of legacy) {
      const voxoraId = String(old.voxoraId || old.voxora_id || old.email || '').trim().toLowerCase();
      if (!/^@[a-z0-9_]{3,24}$/.test(voxoraId)) {
        remaining.push(old);
        continue;
      }
      try {
        await api('/api/contacts', {
          method: 'POST',
          body: JSON.stringify({
            name: old.name || 'Contact',
            voxora_id: voxoraId,
            category: ['Family', 'Friends', 'Work', 'Other'].includes(old.category) ? old.category : 'Other',
            favorite: Boolean(old.favorite),
            priority: Boolean(old.priority),
            emergency: Boolean(old.emergency),
          }),
        });
        migrated++;
      } catch (error) {
        if (error.message.includes('already in your contacts')) {
          migrated++;
        } else {
          remaining.push(old);
        }
      }
    }

    saveLegacy(remaining);
    if (migrated) toast(`${migrated} existing contact(s) migrated to your account.`);
  }

  let contactsLoadPromise = null;
  let lastContactsLoad = 0;

  async function loadContacts(options = {}) {
    const silent = Boolean(options.silent);
    const now = Date.now();
    if (contactsLoadPromise) return contactsLoadPromise;
    if (silent && now - lastContactsLoad < 1500) return;

    lastContactsLoad = now;
    if (!token()) {
      redirectToAuth();
      return;
    }

    if (!silent) showLoading(true);

    contactsLoadPromise = (async () => {
      try {
        contacts = await api('/api/contacts');
        await migrateLegacyContacts();
        contacts = await api('/api/contacts');
        render();
      } catch (error) {
        console.error('Contacts loading error:', error);
        toast(error.message || 'Could not load contacts.', true);
        if (!contacts.length) {
          grid.replaceChildren();
          empty.classList.remove('hidden');
          empty.classList.add('flex');
        }
      } finally {
        if (!silent) showLoading(false);
      }
    })();

    try {
      await contactsLoadPromise;
    } finally {
      contactsLoadPromise = null;
    }
  }

  // Phone/tablet: collapse each card to a tappable name row. Desktop CSS ignores all of this
  // (toggle hidden, details always visible), so the desktop layout is unchanged.
  function makeCompactCard(card, contact) {
    const header = card.firstElementChild;
    if (!header || !window.voxoraRows) return;
    const identity = header.firstElementChild;
    if (!identity) return;

    const bits = [contact.category];
    if (contact.priority) bits.push('Priority');
    if (contact.emergency) bits.push('Emergency');
    const row = window.voxoraRows.makeRow({
      key: `contact:${contact.id}`,
      name: contact.name,
      subtitle: contact.voxora_id,
      detailNodes: [],
    });
    const toggle = row.querySelector('.voxora-row-toggle');
    const panel = row.querySelector('.voxora-row-details');
    toggle.setAttribute('aria-label', `${contact.name}, ${bits.join(', ')}`);

    identity.classList.add('voxora-desktop-only');
    header.insertBefore(toggle, identity);

    // Everything after the header (badges + footer with Voice Call / Edit / etc.) becomes the details panel.
    panel.classList.add('voxora-card-details');
    while (header.nextSibling) panel.appendChild(header.nextSibling);
    card.appendChild(panel);
    panel.id = toggle.getAttribute('aria-controls');

    card.classList.add('voxora-row');
    card.dataset.rowKey = `contact:${contact.id}`;
    if (window.voxoraOpenRowKey === card.dataset.rowKey) {
      card.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
    }
  }

  function render() {
    grid.replaceChildren();

    const query = search.value.trim().toLowerCase();
    const filtered = contacts.filter(contact => {
      const name = (contact.name || '').toLowerCase();
      const id = (contact.voxora_id || '').toLowerCase();
      const category = (contact.category || '').toLowerCase();

      const matchesSearch = name.includes(query) || id.includes(query) || category.includes(query);
      const matchesCategory =
        activeCategory === 'All' ||
        (activeCategory === 'Favourite' && contact.favorite) ||
        (activeCategory === 'Priority' && contact.priority) ||
        contact.category === activeCategory;

      return matchesSearch && matchesCategory;
    });

    filtered.forEach(contact => {
      const card = template.cloneNode(true);
      card.dataset.name = (contact.name || '').toLowerCase();
      card.dataset.cat = contact.category;
      card.dataset.fav = String(contact.favorite);
      card.dataset.prio = String(contact.priority);

      const nameEl = card.querySelector('h2');
      const idText = card.querySelector('p.font-mono');
      const avatar = card.querySelector('img');
      const badges = card.querySelectorAll('div.flex.flex-wrap.items-center.gap-gutter-xs span');
      const footer = card.querySelector('.pt-gutter-sm');
      const star = card.querySelector('[aria-label="Favourite"]');

      if (nameEl) nameEl.textContent = contact.name;
      if (idText) idText.textContent = contact.voxora_id;

      if (avatar) {
        const initials = contact.name
          .split(/\s+/)
          .map(part => part[0] || '')
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'V';
        const replacement = document.createElement('div');
        replacement.className = 'w-12 h-12 rounded-full shrink-0 flex items-center justify-center bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-bold';
        replacement.textContent = initials;
        avatar.replaceWith(replacement);
      }

      if (badges[0]) badges[0].textContent = contact.category;

      if (badges[1]) {
        if (contact.priority) {
          badges[1].textContent = 'Priority';
        } else {
          badges[1].remove();
        }
      } else if (contact.priority) {
        const badge = document.createElement('span');
        badge.className = 'px-2.5 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container font-label text-label-sm text-status-excellent';
        badge.textContent = 'Priority';
        card.querySelector('div.flex.flex-wrap.items-center.gap-gutter-xs')?.appendChild(badge);
      }

      card.querySelectorAll('.voxora-emergency-badge').forEach(n => n.remove());
      if (contact.emergency) {
        const em = document.createElement('span');
        em.className = 'voxora-emergency-badge px-2.5 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container font-label text-label-sm text-status-very-weak';
        em.textContent = 'Emergency';
        card.querySelector('div.flex.flex-wrap.items-center.gap-gutter-xs')?.appendChild(em);
      }

      if (star) {
        star.textContent = contact.favorite ? 'star' : 'star_border';
        star.style.cursor = 'pointer';
        star.setAttribute('role', 'button');
        star.setAttribute('tabindex', '0');
        star.setAttribute('aria-label', contact.favorite ? 'Remove favourite' : 'Add favourite');
        const toggleFavourite = () => updateContact(contact, { favorite: !contact.favorite });
        star.addEventListener('click', toggleFavourite);
        star.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggleFavourite();
          }
        });
      }

      if (footer) {
        const footerText = footer.querySelector('span');
        if (footerText) footerText.textContent = 'VOXORA contact';

        const callLink = footer.querySelector('a');
        if (callLink) {
          callLink.href = `/calling?to=${encodeURIComponent(contact.user_id)}&name=${encodeURIComponent(contact.name)}`;
          callLink.target = '_top';
          callLink.addEventListener('click', event => {
            event.preventDefault();
            if (!token()) {
              toast('Please sign in before starting a call.', true);
              redirectToAuth();
              return;
            }
            if (!contact.user_id) {
              toast('Recipient ID is missing. Refresh Contacts and try again.', true);
              return;
            }
            sessionStorage.setItem('voxora_call_target_id', String(contact.user_id));
            sessionStorage.setItem('voxora_call_target_name', contact.name);
            const targetUrl = `/calling?to=${encodeURIComponent(contact.user_id)}&name=${encodeURIComponent(contact.name)}`;
            if (typeof window.voxoraNavigate === 'function') {
              window.voxoraNavigate(targetUrl);
            } else {
              window.top.location.href = targetUrl;
            }
          });
        }

        const actions = document.createElement('div');
        actions.className = 'flex flex-wrap gap-2 mt-2';
        actions.innerHTML = `
          <button type="button" class="contact-edit px-3 py-1.5 rounded-md border border-light-outline-variant dark:border-dark-outline-variant text-xs font-label">Edit</button>
          <button type="button" class="contact-priority px-3 py-1.5 rounded-md border border-light-outline-variant dark:border-dark-outline-variant text-xs font-label">
            ${contact.priority ? 'Remove priority' : 'Make priority'}
          </button>
          <button type="button" class="contact-emergency px-3 py-1.5 rounded-md border border-light-outline-variant dark:border-dark-outline-variant text-xs font-label" aria-pressed="${Boolean(contact.emergency)}">
            ${contact.emergency ? 'Remove emergency' : 'Make emergency'}
          </button>
          <button type="button" class="contact-delete px-3 py-1.5 rounded-md border border-light-error/40 dark:border-dark-error/40 text-light-error dark:text-dark-error text-xs font-label">Delete</button>
        `;
        footer.appendChild(actions);

        actions.querySelector('.contact-edit').addEventListener('click', () => {
          editingId = contact.id;
          document.getElementById('new-name').value = contact.name;
          document.getElementById('new-handle').value = contact.voxora_id;
          document.getElementById('new-handle').disabled = true;
          document.getElementById('new-cat').value = contact.category;
          document.getElementById('new-favourite').checked = Boolean(contact.favorite);
          document.getElementById('new-priority').checked = Boolean(contact.priority);
          document.getElementById('new-emergency').checked = Boolean(contact.emergency);
          form.querySelector('button[type="submit"]').textContent = 'Update Contact';
          if (panelTitle) panelTitle.textContent = 'Edit Contact';

          if (panel.classList.contains('hidden')) {
            panel.classList.remove('hidden');
            panel.classList.add('flex');
          }
          document.getElementById('new-name').focus();
        });

        actions.querySelector('.contact-emergency').addEventListener('click', () => {
          updateContact(contact, { emergency: !contact.emergency });
        });
        actions.querySelector('.contact-priority').addEventListener('click', () => {
          updateContact(contact, { priority: !contact.priority });
        });

        actions.querySelector('.contact-delete').addEventListener('click', async () => {
          if (!confirm(`Delete ${contact.name} from your contacts?`)) return;
          try {
            await api(`/api/contacts/${contact.id}`, { method: 'DELETE' });
            contacts = contacts.filter(item => item.id !== contact.id);
            render();
            toast('Contact deleted successfully.');
          } catch (error) {
            toast(error.message, true);
          }
        });
      }

      makeCompactCard(card, contact);
      grid.appendChild(card);
    });

    const hasContacts = filtered.length > 0;
    if (empty) {
      empty.classList.toggle('hidden', hasContacts);
      empty.classList.toggle('flex', !hasContacts);
    }
  }

  async function updateContact(contact, changes) {
    if (busy) return;
    setBusy(true);
    try {
      const updated = {
        name: changes.name ?? contact.name,
        category: changes.category ?? contact.category,
        favorite: changes.favorite ?? contact.favorite,
        priority: changes.priority ?? contact.priority,
        emergency: changes.emergency ?? Boolean(contact.emergency),
      };
      const result = await api(`/api/contacts/${contact.id}`, {
        method: 'PUT',
        body: JSON.stringify(updated),
      });
      contacts = contacts.map(item => (item.id === contact.id ? result : item));
      render();
      toast('Contact updated successfully.');
    } catch (error) {
      toast(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;

    const name = document.getElementById('new-name').value.trim();
    let voxoraId = document.getElementById('new-handle').value.trim().toLowerCase();
    if (voxoraId && !voxoraId.startsWith('@')) voxoraId = '@' + voxoraId;

    const category = document.getElementById('new-cat').value;
    const favorite = document.getElementById('new-favourite').checked;
    const priority = document.getElementById('new-priority').checked;
    const emergency = document.getElementById('new-emergency').checked;

    if (!name || !voxoraId) {
      toast('Please enter a name and VOXORA ID.', true);
      return;
    }

    if (!/^@[a-z0-9_]{3,24}$/.test(voxoraId)) {
      toast('Use @ followed by 3–24 letters, numbers or underscores.', true);
      return;
    }

    setBusy(true);
    try {
      if (editingId) {
        const result = await api(`/api/contacts/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, category, favorite, priority, emergency }),
        });
        contacts = contacts.map(item => (item.id === editingId ? result : item));
        toast('Contact updated successfully.');
      } else {
        const result = await api('/api/contacts', {
          method: 'POST',
          body: JSON.stringify({
            name,
            voxora_id: voxoraId,
            category,
            favorite,
            priority,
            emergency,
          }),
        });
        contacts.unshift(result);
        toast('Contact added successfully.');
      }

      resetFormState();
      if (!panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        panel.classList.remove('flex');
      }
      render();
    } catch (error) {
      toast(error.message || 'Could not save contact.', true);
    } finally {
      setBusy(false);
    }
  }

  function toggleAddContact() {
    const opening = panel.classList.contains('hidden');
    if (opening) {
      panel.classList.remove('hidden');
      panel.classList.add('flex');
      document.getElementById('new-name').focus();
    } else {
      panel.classList.add('hidden');
      panel.classList.remove('flex');
      resetFormState();
    }
  }

  function setCategory(category, button) {
    activeCategory = category;

    document.querySelectorAll('.cat-btn').forEach(item => {
      item.className = 'cat-btn px-3 py-1.5 rounded-sm font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant';
    });

    if (button) {
      button.className = 'cat-btn px-3 py-1.5 rounded-sm font-label text-label-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary';
    }

    render();
  }

  function applyHashCategory() {
    if (location.hash === '#favourites') {
      const favBtn = [...document.querySelectorAll('.cat-btn')].find(b =>
        (b.getAttribute('onclick') || '').includes("'Favourite'")
      );
      setCategory('Favourite', favBtn);
    } else if (activeCategory === 'Favourite' && location.hash === '') {
      const allBtn = document.querySelector('.cat-btn');
      setCategory('All', allBtn);
    }
  }

  function resetFilters() {
    search.value = '';
    setCategory('All', document.querySelector('.cat-btn'));
  }

  if (!document.getElementById('new-favourite')) {
    const options = document.createElement('div');
    options.className = 'sm:col-span-4 flex flex-wrap gap-5 text-sm';
    options.innerHTML = `
      <label class="flex items-center gap-2 cursor-pointer">
        <input id="new-favourite" type="checkbox" class="rounded accent-blue-600">
        Favourite
      </label>
      <label class="flex items-center gap-2 cursor-pointer">
        <input id="new-priority" type="checkbox" class="rounded accent-blue-600">
        Priority contact
      </label>
      <label class="flex items-center gap-2 cursor-pointer">
        <input id="new-emergency" type="checkbox" class="rounded accent-red-600">
        Emergency contact
      </label>
    `;
    form.insertBefore(options, form.querySelector('button[type="submit"]'));
  }

  window.addContact = handleSubmit;
  window.toggleAddContact = toggleAddContact;
  window.setCategory = setCategory;
  window.resetFilters = resetFilters;
  window.filterContacts = render;
  window.toggleLoadingState = () => loadContacts();

  search.addEventListener('input', render);
  form.addEventListener('submit', handleSubmit);
  form.addEventListener('reset', () => {
    editingId = null;
    const handle = document.getElementById('new-handle');
    if (handle) handle.disabled = false;
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Save Contact';
    if (panelTitle) panelTitle.textContent = 'New Contact';
  });

  applyHashCategory();
  loadContacts();

  window.addEventListener('hashchange', applyHashCategory);
  window.addEventListener('pageshow', () => loadContacts({ silent: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      loadContacts({ silent: true });
    }
  });
})();
