(() => {
  'use strict';

  const token = localStorage.getItem('voxora_access_token');
  if (!token) {
    if (typeof window.voxoraNavigate === 'function') {
      window.voxoraNavigate('/authentication');
    } else {
      window.top.location.href = '/authentication';
    }
    return;
  }

  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);

  function applyAccountUI(user) {
    window.voxoraCurrentUser = user;
    const name = user.name || 'VOXORA User';
    const id = user.voxora_id || user.voxoraId || '';
    const email = user.email || '';
    const initial = name.trim().charAt(0).toUpperCase() || 'V';

    const profileName = document.getElementById('voxora-profile-name');
    const profileId = document.getElementById('voxora-profile-id');
    const avatar = document.getElementById('voxora-avatar');
    const welcome = document.getElementById('voxora-welcome');

    if (profileName) profileName.textContent = name;
    if (profileId) profileId.textContent = id || email || 'VOXORA account';
    if (avatar) avatar.textContent = initial;
    if (welcome) welcome.textContent = `Welcome back, ${name}!`;

    const sidebarName = document.getElementById('voxora-sidebar-name');
    const sidebarSubtitle = document.getElementById('voxora-sidebar-subtitle');
    const sidebarAvatar = document.getElementById('voxora-sidebar-avatar');
    if (sidebarName) sidebarName.textContent = name;
    if (sidebarSubtitle) sidebarSubtitle.textContent = id || email || 'VOXORA account';
    if (sidebarAvatar) sidebarAvatar.textContent = initial;

    const nameInput = document.getElementById('prof-name');
    const emailInput = document.getElementById('prof-email');
    const displayName = document.getElementById('settings-display-name');
    const displayEmail = document.getElementById('settings-display-email');
    const displayId = document.getElementById('settings-display-id');
    const settingsAvatar = document.getElementById('settings-avatar');

    if (nameInput) nameInput.value = name;
    if (emailInput) emailInput.value = email;
    if (displayName) displayName.textContent = name;
    if (displayEmail) displayEmail.textContent = email || 'Email unavailable';
    if (displayId) displayId.textContent = id;
    if (settingsAvatar) settingsAvatar.textContent = initial;

    // "Your VOXORA ID" cards: show the signed-in user's real ID, or disable copy if none.
    document.querySelectorAll('[data-voxora-id]').forEach(el => {
      el.textContent = id || 'Unavailable';
    });
    document.querySelectorAll('[data-voxora-copy-id]').forEach(btn => {
      btn.disabled = !id;
    });

    document.dispatchEvent(new CustomEvent('voxora:user-loaded', { detail: user }));
  }

  // Copy the real ID of the signed-in user (read at click time, never hardcoded).
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); }
    if (!ok) throw new Error('copy failed');
  }

  function showCopyStatus(btn, message, isError) {
    const card = btn.closest('[data-voxora-id-card]');
    const status = card && card.querySelector('[data-voxora-copy-status]');
    if (!status) return;
    status.textContent = message;
    status.style.color = isError ? '#dc2626' : '#16a34a';
    clearTimeout(status._t);
    status._t = setTimeout(() => { status.textContent = ''; }, 3000);
  }

  document.addEventListener('click', async event => {
    const btn = event.target.closest && event.target.closest('[data-voxora-copy-id]');
    if (!btn) return;
    const user = window.voxoraCurrentUser || {};
    const id = user.voxora_id || user.voxoraId || '';
    if (!id) {
      showCopyStatus(btn, 'No VOXORA ID available to copy.', true);
      return;
    }
    try {
      await copyText(id);
      showCopyStatus(btn, 'Copied!', false);
    } catch {
      showCopyStatus(btn, 'Could not copy. Select the ID and copy it manually.', true);
    }
  });

  window.voxoraApplyAccountUI = applyAccountUI;

  async function loadAccount() {
    let user = {};
    try {
      const response = await fetch(`${API}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 401) {
        if (typeof window.voxoraClearSession === 'function') {
          window.voxoraClearSession();
        } else {
          localStorage.removeItem('voxora_access_token');
          localStorage.removeItem('voxora_user');
        }
        if (typeof window.voxoraNavigate === 'function') {
          window.voxoraNavigate('/authentication');
        } else {
          window.top.location.href = '/authentication';
        }
        return;
      }

      if (response.ok) {
        user = await response.json();
        localStorage.setItem('voxora_user', JSON.stringify(user));
      } else {
        user = JSON.parse(localStorage.getItem('voxora_user') || '{}');
      }
    } catch (error) {
      console.error('VOXORA account profile:', error);
      try {
        user = JSON.parse(localStorage.getItem('voxora_user') || '{}');
      } catch {
        user = {};
      }
    }

    applyAccountUI(user);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadAccount);
  } else {
    loadAccount();
  }
})();
