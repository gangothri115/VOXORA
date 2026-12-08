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

    document.dispatchEvent(new CustomEvent('voxora:user-loaded', { detail: user }));
  }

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
