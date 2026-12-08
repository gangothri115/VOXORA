(() => {
  'use strict';

  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = () => localStorage.getItem('voxora_access_token');
  const $ = id => document.getElementById(id);

  async function api(path, options = {}) {
    const t = token();
    if (!t) {
      window.voxoraNavigate?.('/authentication');
      throw new Error('Authentication required');
    }
    const resp = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${t}`,
        ...(options.headers || {}),
      },
    });
    if (resp.status === 401) {
      window.voxoraClearSession?.();
      window.voxoraNavigate?.('/authentication');
      throw new Error('Session expired. Please sign in again.');
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(typeof data.detail === 'string' ? data.detail : `Request failed (${resp.status})`);
    }
    return data;
  }

  function showBanner(msg, isError = false) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg, isError);
    } else {
      window.VoxoraPrefs?.toast(msg, isError);
    }
  }

  async function refreshSessions() {
    const listEl = $('sessions-list');
    const summaryEl = $('sessions-summary');
    const revokeBtn = $('revoke-others-btn');
    if (!listEl) return;
    try {
      const sessions = await api('/api/auth/sessions');
      listEl.replaceChildren();
      if (summaryEl) {
        summaryEl.textContent = `${sessions.length} active session${sessions.length === 1 ? '' : 's'}.`;
      }
      const otherCount = sessions.filter(s => !s.current).length;
      if (revokeBtn) {
        revokeBtn.disabled = otherCount === 0;
        revokeBtn.classList.toggle('opacity-50', otherCount === 0);
        revokeBtn.classList.toggle('cursor-not-allowed', otherCount === 0);
      }
      sessions.forEach(s => {
        const row = document.createElement('div');
        row.className = 'flex flex-wrap items-center justify-between gap-2 py-2 border-b border-light-outline-variant dark:border-dark-outline-variant last:border-b-0 text-xs';
        const left = document.createElement('div');
        left.className = 'min-w-0';
        const ua = document.createElement('p');
        ua.className = 'font-label truncate max-w-xs';
        ua.textContent = s.user_agent || 'Browser session';
        const meta = document.createElement('p');
        meta.className = 'opacity-70 font-mono';
        meta.textContent = `${s.ip_address || 'unknown'} · Last active ${new Date(s.last_seen_at).toLocaleString()}`;
        left.append(ua, meta);

        const badge = document.createElement('span');
        badge.className = s.current
          ? 'px-2 py-0.5 rounded-full bg-status-excellent/15 text-status-excellent font-label'
          : 'px-2 py-0.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container font-label opacity-80';
        badge.textContent = s.current ? 'Current' : 'Active';

        row.append(left, badge);
        listEl.appendChild(row);
      });
    } catch (err) {
      if (summaryEl) summaryEl.textContent = err.message || 'Could not load active sessions.';
    }
  }

  function renderEmailVerification(user, caps) {
    const badge = $('email-verified-badge');
    const actionBtn = $('verify-email-btn');
    const note = $('email-verify-note');
    if (!badge) return;

    if (user.email_verified) {
      badge.textContent = 'Verified';
      badge.className = 'px-2.5 py-0.5 rounded-full bg-status-excellent/15 text-status-excellent font-label text-label-sm';
      if (actionBtn) actionBtn.classList.add('hidden');
      if (note) note.classList.add('hidden');
    } else {
      badge.textContent = 'Unverified';
      badge.className = 'px-2.5 py-0.5 rounded-full bg-status-weak/15 text-status-weak font-label text-label-sm';
      if (actionBtn) {
        actionBtn.classList.remove('hidden');
        if (!caps.smtp_configured) {
          actionBtn.disabled = true;
          actionBtn.classList.add('opacity-50', 'cursor-not-allowed');
          if (note) {
            note.textContent = 'SMTP delivery is not configured on this server (SMTP_HOST/SMTP_FROM required).';
            note.classList.remove('hidden');
          }
        }
      }
    }
  }

  function renderTwoFactorState(user) {
    const badge = $('twofa-status-badge');
    const setupBtn = $('twofa-start-btn');
    const disablePanel = $('twofa-disable-panel');
    const setupPanel = $('twofa-setup-panel');
    if (!badge) return;

    if (user.totp_enabled) {
      badge.textContent = 'Enabled';
      badge.className = 'px-2.5 py-0.5 rounded-full bg-status-excellent/15 text-status-excellent font-label text-label-sm';
      setupBtn?.classList.add('hidden');
      setupPanel?.classList.add('hidden');
      disablePanel?.classList.remove('hidden');
    } else {
      badge.textContent = 'Disabled';
      badge.className = 'px-2.5 py-0.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest font-label text-label-sm';
      setupBtn?.classList.remove('hidden');
      disablePanel?.classList.add('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!token()) {
      window.voxoraNavigate?.('/authentication');
      return;
    }

    let caps = { smtp_configured: false };
    try {
      const r = await fetch(`${API}/api/auth/capabilities`);
      if (r.ok) caps = await r.json();
    } catch {}

    let user = {};
    try {
      user = await api('/api/auth/me');
      localStorage.setItem('voxora_user', JSON.stringify(user));
      window.voxoraApplyAccountUI?.(user);
    } catch {
      return;
    }

    renderEmailVerification(user, caps);
    renderTwoFactorState(user);
    refreshSessions();

    if (user.auth_provider !== 'local') {
      $('delete-password-wrap')?.classList.add('hidden');
      $('twofa-disable-password-wrap')?.classList.add('hidden');
    }

    // Revoke other sessions
    $('revoke-others-btn')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/auth/sessions/revoke-others', { method: 'POST' });
        showBanner(`Revoked ${res.revoked_count} other session(s).`);
        await refreshSessions();
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    // Change password
    $('password-change-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const current_password = $('cur-password').value;
      const new_password = $('new-password').value;
      const confirm_password = $('confirm-password').value;
      if (!current_password || !new_password) {
        showBanner('Enter your current and new password.', true);
        return;
      }
      if (new_password.length < 8) {
        showBanner('New password must be at least 8 characters.', true);
        return;
      }
      if (new_password !== confirm_password) {
        showBanner('New password confirmation does not match.', true);
        return;
      }
      try {
        const res = await api('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ current_password, new_password }),
        });
        e.target.reset();
        showBanner(`Password updated. Revoked ${res.revoked_other_sessions} other session(s).`);
        await refreshSessions();
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    // Request email verification
    $('verify-email-btn')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/auth/verify-email/request', { method: 'POST' });
        showBanner(res.message || 'Verification code sent.');
        window.voxoraNavigate?.('/authentication?tab=verify');
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    // 2FA setup
    $('twofa-start-btn')?.addEventListener('click', async () => {
      try {
        const data = await api('/api/auth/2fa/setup', { method: 'POST' });
        $('twofa-secret-value').textContent = data.secret;
        $('twofa-uri-value').textContent = data.otpauth_uri;
        $('twofa-setup-panel').classList.remove('hidden');
        $('twofa-recovery-box').classList.add('hidden');
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    $('twofa-enable-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const code = $('twofa-enable-code').value.trim();
      if (!/^\d{6}$/.test(code)) {
        showBanner('Enter the 6-digit code from your authenticator app.', true);
        return;
      }
      try {
        const res = await api('/api/auth/2fa/enable', {
          method: 'POST',
          body: JSON.stringify({ code }),
        });
        user.totp_enabled = true;
        localStorage.setItem('voxora_user', JSON.stringify(user));
        renderTwoFactorState(user);
        const list = $('twofa-recovery-list');
        list.replaceChildren();
        (res.recovery_codes || []).forEach(c => {
          const item = document.createElement('code');
          item.className = 'px-2 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container font-mono text-xs';
          item.textContent = c;
          list.appendChild(item);
        });
        $('twofa-recovery-box').classList.remove('hidden');
        e.target.reset();
        showBanner('Two-factor authentication enabled. Save your recovery codes now.');
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    $('twofa-disable-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const password = $('twofa-disable-password')?.value || '';
      const code = $('twofa-disable-code').value.trim();
      try {
        await api('/api/auth/2fa/disable', {
          method: 'POST',
          body: JSON.stringify({ password: password || null, code }),
        });
        user.totp_enabled = false;
        localStorage.setItem('voxora_user', JSON.stringify(user));
        renderTwoFactorState(user);
        $('twofa-recovery-box')?.classList.add('hidden');
        e.target.reset();
        showBanner('Two-factor authentication disabled.');
      } catch (err) {
        showBanner(err.message, true);
      }
    });

    // Account deletion
    $('delete-account-toggle')?.addEventListener('click', () => {
      $('delete-account-form')?.classList.toggle('hidden');
    });

    $('delete-account-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const confirmation = $('delete-confirm-text').value.trim();
      const password = $('delete-confirm-password')?.value || '';
      if (confirmation.toUpperCase() !== 'DELETE') {
        showBanner('Type DELETE to confirm permanent account deletion.', true);
        return;
      }
      try {
        await api('/api/auth/me', {
          method: 'DELETE',
          body: JSON.stringify({ confirmation, password: password || null }),
        });
        window.voxoraClearSession?.();
        window.voxoraNavigate?.('/authentication');
      } catch (err) {
        showBanner(err.message, true);
      }
    });
  });
})();
