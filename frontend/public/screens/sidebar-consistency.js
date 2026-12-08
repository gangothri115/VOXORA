(() => {
  'use strict';

  const currentSlug = location.pathname
    .split('/')
    .pop()
    .replace('.html', '') || 'dashboard';

  function getActiveKey() {
    if (currentSlug === 'contacts' && location.hash === '#favourites') return 'favourites';
    return currentSlug;
  }

  const links = [
    ['/dashboard', 'dashboard', 'Overview', 'dashboard'],
    ['/contacts', 'contacts', 'Contacts', 'contacts'],
    ['/contacts#favourites', 'favourites', 'Favourites', 'star'],
    ['/analytics', 'analytics', 'Call Analytics', 'monitoring'],
    ['/privacy', 'privacy', 'Privacy Settings', 'shield_lock'],
    ['/ai-assistant', 'ai-assistant', 'Diagnostics', 'smart_toy'],
    ['/audio-settings', 'audio-settings', 'Audio Settings', 'graphic_eq'],
    ['/network-mode', 'network-mode', 'Network Mode', 'speed'],
    ['/settings', 'settings', 'Settings', 'settings'],
    ['/landing', 'landing', 'About VOXORA', 'info'],
  ];

  function renderDesktopSidebar() {
    const nav = document.querySelector('nav[aria-label="Sidebar"]');
    if (!nav) return;

    const activeKey = getActiveKey();
    nav.replaceChildren();

    links.forEach(([href, key, label, icon]) => {
      const active = activeKey === key;
      const a = document.createElement('a');
      a.href = href;
      a.target = '_top';
      if (active) a.setAttribute('aria-current', 'page');

      a.className = active
        ? 'flex items-center gap-gutter-sm px-3 py-2.5 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg'
        : 'flex items-center gap-gutter-sm px-3 py-2.5 rounded-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container font-label text-label-lg';

      const symbol = document.createElement('span');
      symbol.className = 'material-symbols-outlined text-title-lg';
      symbol.setAttribute('aria-hidden', 'true');
      symbol.textContent = icon;

      const text = document.createElement('span');
      text.textContent = label;

      a.append(symbol, text);
      nav.appendChild(a);
    });
  }

  function renderSidebarFooter() {
    const aside = document.querySelector('aside');
    if (!aside) return;

    // Normalize every aside footer card (remove hardcoded Maya Lin cards & ensure Logout exists on every page)
    let footerCard = aside.querySelector(':scope > div:last-child');
    if (!footerCard) return;

    let user = {};
    try {
      user = JSON.parse(localStorage.getItem('voxora_user') || '{}');
    } catch {}
    const name = user.name || 'VOXORA User';
    const voxoraId = user.voxora_id || 'VOXORA account';

    footerCard.className =
      'p-gutter-sm rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center gap-gutter-sm';

    const avatar = document.createElement('div');
    avatar.id = 'voxora-avatar';
    avatar.className =
      'w-9 h-9 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center font-label font-bold shrink-0';
    avatar.textContent = name.trim().charAt(0).toUpperCase() || 'V';

    const info = document.createElement('div');
    info.className = 'min-w-0 flex-1';

    const nameEl = document.createElement('p');
    nameEl.id = 'voxora-profile-name';
    nameEl.className = 'font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate';
    nameEl.textContent = name;

    const idEl = document.createElement('p');
    idEl.id = 'voxora-profile-id';
    idEl.className = 'font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate';
    idEl.textContent = voxoraId;

    info.append(nameEl, idEl);

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.title = 'Log out';
    logoutBtn.setAttribute('aria-label', 'Log out');
    logoutBtn.className =
      'w-9 h-9 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error shrink-0';
    logoutBtn.innerHTML = '<span class="material-symbols-outlined text-title-lg" aria-hidden="true">logout</span>';
    logoutBtn.addEventListener('click', () => {
      if (typeof window.voxoraLogout === 'function') window.voxoraLogout();
    });

    footerCard.replaceChildren(avatar, info, logoutBtn);
  }

  function renderMobileHeaderAndNav() {
    // Add About + Logout quick actions to mobile top header
    const mobileHeader = document.querySelector('header.lg\\:hidden');
    if (mobileHeader && !mobileHeader.querySelector('[data-voxora-mobile-actions]')) {
      const themeBtn = mobileHeader.querySelector('button[aria-label="Toggle theme"]');
      const right = document.createElement('div');
      right.dataset.voxoraMobileActions = '1';
      right.className = 'flex items-center gap-2';

      const aboutLink = document.createElement('a');
      aboutLink.href = '/landing';
      aboutLink.target = '_top';
      aboutLink.setAttribute('aria-label', 'About VOXORA');
      aboutLink.title = 'About VOXORA';
      aboutLink.className = 'w-10 h-10 rounded-full inline-flex items-center justify-center bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface';
      aboutLink.innerHTML = '<span class="material-symbols-outlined text-title-md" aria-hidden="true">info</span>';

      const audioLink = document.createElement('a');
      audioLink.href = '/audio-settings';
      audioLink.target = '_top';
      audioLink.setAttribute('aria-label', 'Audio Settings');
      audioLink.title = 'Audio Settings';
      audioLink.className = 'w-10 h-10 rounded-full inline-flex items-center justify-center bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface';
      audioLink.innerHTML = '<span class="material-symbols-outlined text-title-md" aria-hidden="true">graphic_eq</span>';

      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.setAttribute('aria-label', 'Log out');
      logoutBtn.title = 'Log out';
      logoutBtn.className = 'w-10 h-10 rounded-full inline-flex items-center justify-center bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface';
      logoutBtn.innerHTML = '<span class="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>';
      logoutBtn.addEventListener('click', () => {
        if (typeof window.voxoraLogout === 'function') window.voxoraLogout();
      });

      if (themeBtn) {
        themeBtn.replaceWith(right);
        right.append(aboutLink, audioLink, themeBtn, logoutBtn);
      }
    }

    const mobileNav = document.querySelector('nav[aria-label="Mobile Navigation"]');
    if (!mobileNav) return;

    const items = [
      ['/dashboard', 'dashboard', 'Overview', 'dashboard'],
      ['/contacts', 'contacts', 'Contacts', 'contacts'],
      ['/analytics', 'analytics', 'Analytics', 'monitoring'],
      ['/settings', 'settings', 'Settings', 'settings'],
    ];

    const activeSlug = currentSlug === 'audio-settings' || currentSlug === 'network-mode'
      ? 'settings'
      : currentSlug;

    mobileNav.replaceChildren();
    items.forEach(([href, slug, label, icon]) => {
      const active = activeSlug === slug;
      const a = document.createElement('a');
      a.href = href;
      a.target = '_top';
      if (active) a.setAttribute('aria-current', 'page');
      a.className = active
        ? 'flex flex-col items-center gap-1 text-light-primary dark:text-dark-primary font-label text-label-sm'
        : 'flex flex-col items-center gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm';

      const sym = document.createElement('span');
      sym.className = 'material-symbols-outlined text-title-lg';
      sym.setAttribute('aria-hidden', 'true');
      sym.textContent = icon;

      const txt = document.createElement('span');
      txt.textContent = label;

      a.append(sym, txt);
      mobileNav.appendChild(a);
    });
  }


  // Responsive navigation drawer (phones + tablets): same links as the desktop sidebar.
  function setupMobileDrawer() {
    const mobileHeader = document.querySelector('header.lg\\:hidden');
    if (!mobileHeader || document.getElementById('voxora-menu-btn')) return;

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.id = 'voxora-menu-btn';
    menuBtn.setAttribute('aria-label', 'Open navigation menu');
    menuBtn.setAttribute('aria-controls', 'voxora-drawer');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.innerHTML = '<span class="material-symbols-outlined text-title-lg" aria-hidden="true">menu</span>';
    mobileHeader.insertBefore(menuBtn, mobileHeader.firstChild);

    const root = document.createElement('div');
    root.id = 'voxora-drawer-root';
    root.hidden = true;

    const backdrop = document.createElement('div');
    backdrop.id = 'voxora-drawer-backdrop';

    const panel = document.createElement('div');
    panel.id = 'voxora-drawer';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Navigation menu');

    const head = document.createElement('div');
    head.className = 'voxora-drawer-head';
    const title = document.createElement('span');
    title.textContent = 'VOXORA';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close navigation menu');
    closeBtn.innerHTML = '<span class="material-symbols-outlined text-title-lg" aria-hidden="true">close</span>';
    head.append(title, closeBtn);

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'Menu');
    nav.style.cssText = 'display:flex;flex-direction:column;gap:2px';
    const activeKey = getActiveKey();
    links.forEach(([href, key, label, icon]) => {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_top';
      if (activeKey === key) a.setAttribute('aria-current', 'page');
      const sym = document.createElement('span');
      sym.className = 'material-symbols-outlined text-title-lg';
      sym.setAttribute('aria-hidden', 'true');
      sym.textContent = icon;
      const txt = document.createElement('span');
      txt.textContent = label;
      a.append(sym, txt);
      // Same-page hash links (Favourites) must still close the drawer.
      a.addEventListener('click', () => close());
      nav.appendChild(a);
    });

    panel.append(head, nav);
    root.append(backdrop, panel);
    document.body.appendChild(root);

    function open() {
      root.hidden = false;
      document.body.classList.add('voxora-drawer-open');
      menuBtn.setAttribute('aria-expanded', 'true');
      closeBtn.focus();
    }
    function close() {
      if (root.hidden) return;
      root.hidden = true;
      document.body.classList.remove('voxora-drawer-open');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.focus();
    }
    menuBtn.addEventListener('click', () => (root.hidden ? open() : close()));
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    window.matchMedia('(min-width: 1024px)').addEventListener('change', e => { if (e.matches) close(); });
  }

  // Normalize sidebar brand link to /dashboard (and About lives in nav)
  const brandLink = document.querySelector('aside a[href*="landing"]');
  if (brandLink) {
    brandLink.href = '/dashboard';
    brandLink.target = '_top';
  }

  renderDesktopSidebar();
  renderSidebarFooter();
  renderMobileHeaderAndNav();
  setupMobileDrawer();

  window.addEventListener('hashchange', renderDesktopSidebar);
})();
