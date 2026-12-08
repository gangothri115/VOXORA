(() => {
  'use strict';

  document.addEventListener('DOMContentLoaded', async () => {
    const token = localStorage.getItem('voxora_access_token');
    if (!token) {
      window.voxoraNavigate?.('/authentication');
      return;
    }

    const API = window.VOXORA_API_BASE ||
      (['localhost', '127.0.0.1'].includes(location.hostname)
        ? `${location.protocol}//${location.hostname}:8000`
        : location.origin);

    const request = async path => {
      const response = await fetch(`${API}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        window.voxoraClearSession?.();
        window.voxoraNavigate?.('/authentication');
        throw new Error('Session expired');
      }
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return response.json();
    };

    const main = document.querySelector('main');
    if (!main) return;

    const sections = [...main.querySelectorAll('section')];
    const summaryCards = sections[0]
      ? [...sections[0].querySelectorAll(':scope > article')]
      : [];

    const setCard = (index, value, description) => {
      const card = summaryCards[index];
      if (!card) return;
      const paragraphs = card.querySelectorAll('p');
      if (paragraphs[0]) paragraphs[0].textContent = value;
      if (paragraphs[1] && description) paragraphs[1].textContent = description;
    };

    const showMessage = (container, message) => {
      if (!container) return;
      container.replaceChildren();
      const p = document.createElement('p');
      p.className = 'py-6 text-center text-light-on-surface-variant dark:text-dark-on-surface-variant';
      p.textContent = message;
      container.appendChild(p);
    };

    function formatDayKey(dateObj) {
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const d = String(dateObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    function renderSevenDayChart(analytics) {
      const totalEl = document.getElementById('voxora-dashboard-total');
      const chartBox = document.getElementById('voxora-dashboard-chart');
      if (!chartBox) return;

      const byDate = new Map();
      (analytics.daily_usage || []).forEach(d => {
        byDate.set(d.date, Number(d.data_mb || 0));
      });

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const dt = new Date(today);
        dt.setDate(today.getDate() - i);
        const key = formatDayKey(dt);
        days.push({
          key,
          label: dt.toLocaleDateString(undefined, { weekday: 'short' }),
          mb: byDate.get(key) || 0,
        });
      }

      const weekTotal = days.reduce((sum, item) => sum + item.mb, 0);
      if (totalEl) {
        totalEl.textContent = `${weekTotal.toFixed(3)} MB (7d)`;
      }

      const maxMb = Math.max(0.01, ...days.map(d => d.mb));
      chartBox.replaceChildren();

      days.forEach((day, index) => {
        const col = document.createElement('div');
        col.className = 'flex-1 h-full flex flex-col justify-end items-center gap-1.5 min-w-0';

        const value = document.createElement('span');
        value.className = 'font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums';
        value.textContent = day.mb > 0 ? day.mb.toFixed(2) : '0';

        const bar = document.createElement('div');
        bar.className = 'voxora-bar-animate w-full max-w-[44px] rounded-t-md ' +
          (day.mb > 0 ? 'bg-electric-blue' : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest');
        bar.style.height = `${day.mb > 0 ? Math.max(8, Math.round((day.mb / maxMb) * 96)) : 4}px`;
        bar.style.animationDelay = `${index * 45}ms`;
        bar.title = `${day.key}: ${day.mb.toFixed(3)} MB`;

        const label = document.createElement('span');
        label.className = 'font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant';
        label.textContent = day.label;

        col.append(value, bar, label);
        chartBox.appendChild(col);
      });
    }

    // ---------------------------------------------------------------------
    // Phone/tablet compact home: search, favourites, recent calls (real data only).
    // Not run on desktop widths, so the laptop dashboard is untouched.
    // ---------------------------------------------------------------------
    const compactMq = window.matchMedia('(max-width: 1023.98px)');
    let compactStarted = false;

    function startCall(userId, name) {
      if (!localStorage.getItem('voxora_access_token')) {
        window.voxoraNavigate?.('/authentication');
        return;
      }
      if (!userId) return;
      sessionStorage.setItem('voxora_call_target_id', String(userId));
      sessionStorage.setItem('voxora_call_target_name', name);
      const target = `/calling?to=${encodeURIComponent(userId)}&name=${encodeURIComponent(name)}`;
      if (typeof window.voxoraNavigate === 'function') window.voxoraNavigate(target);
      else window.top.location.href = target;
    }

    const callButton = (userId, name) => {
      const a = document.createElement('a');
      a.href = `/calling?to=${encodeURIComponent(userId)}&name=${encodeURIComponent(name)}`;
      a.target = '_top';
      a.className = 'voxora-action voxora-action-primary';
      a.setAttribute('aria-label', `Voice call ${name}`);
      a.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">call</span><span>Voice Call</span>';
      a.addEventListener('click', event => {
        event.preventDefault();
        startCall(userId, name);
      });
      return a;
    };

    const linkButton = (href, label, icon) => {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_top';
      a.className = 'voxora-action';
      const i = document.createElement('span');
      i.className = 'material-symbols-outlined';
      i.setAttribute('aria-hidden', 'true');
      i.textContent = icon;
      const t = document.createElement('span');
      t.textContent = label;
      a.append(i, t);
      return a;
    };

    const detailLine = (label, value) => {
      const p = document.createElement('p');
      p.className = 'voxora-detail';
      const l = document.createElement('span');
      l.className = 'voxora-detail-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.textContent = value;
      p.append(l, v);
      return p;
    };

    const actionsWrap = (...nodes) => {
      const div = document.createElement('div');
      div.className = 'voxora-actions';
      nodes.forEach(n => n && div.appendChild(n));
      return div;
    };

    const emptyNote = (container, text, linkHref, linkLabel) => {
      container.replaceChildren();
      const p = document.createElement('p');
      p.className = 'voxora-empty';
      p.textContent = text;
      container.appendChild(p);
      if (linkHref) {
        const a = document.createElement('a');
        a.href = linkHref;
        a.target = '_top';
        a.className = 'voxora-link';
        a.textContent = linkLabel;
        container.appendChild(a);
      }
    };

    function contactRow(contact, prefix) {
      const bits = [contact.category];
      if (contact.priority) bits.push('Priority');
      if (contact.emergency) bits.push('Emergency');
      const details = [
        detailLine('VOXORA ID', contact.voxora_id || '—'),
        detailLine('Category', bits.join(' · ')),
        actionsWrap(
          contact.user_id ? callButton(contact.user_id, contact.name) : null,
          linkButton('/contacts', 'Manage in Contacts', 'contacts')
        ),
      ];
      return window.voxoraRows.makeRow({
        key: `${prefix}:${contact.id}`,
        name: contact.name,
        subtitle: contact.voxora_id,
        detailNodes: details,
      });
    }

    function callRow(call, index) {
      const name = call.peer_name || 'VOXORA contact';
      const when = call.started_at ? new Date(call.started_at).toLocaleString() : 'Date unavailable';
      const secs = Number(call.duration_seconds || 0);
      const status = call.status || 'completed';
      const details = [
        detailLine('Status', status.charAt(0).toUpperCase() + status.slice(1)),
        detailLine('Direction', call.direction || 'Call'),
        detailLine('Started', when),
        detailLine('Duration', `${Math.floor(secs / 60)}m ${secs % 60}s`),
        detailLine('Data used', `${Number(call.data_mb || 0).toFixed(3)} MB`),
        actionsWrap(
          call.peer_id ? callButton(call.peer_id, name) : null,
          linkButton('/analytics', 'Call analytics', 'monitoring')
        ),
      ];
      const day = call.started_at ? new Date(call.started_at).toLocaleDateString() : '';
      return window.voxoraRows.makeRow({
        key: `recent:${call.id ?? index}`,
        name,
        subtitle: `${call.direction || 'Call'} · ${status}${day ? ` · ${day}` : ''}`,
        detailNodes: details,
      });
    }

    async function startCompactHome() {
      if (compactStarted || !window.voxoraRows) return;
      const root = document.getElementById('voxora-compact-home');
      if (!root) return;
      compactStarted = true;

      const favsList = document.getElementById('home-favs-list');
      const recentsList = document.getElementById('home-recents-list');
      const resultsBox = document.getElementById('home-results');
      const resultsList = document.getElementById('home-results-list');
      const favsBox = document.getElementById('home-favs');
      const searchInput = document.getElementById('home-search');

      let contacts = null; // null = failed to load
      let history = null;

      const [c, h] = await Promise.allSettled([
        request('/api/contacts'),
        request('/api/call-history?limit=10'),
      ]);
      if (c.status === 'fulfilled' && Array.isArray(c.value)) contacts = c.value;
      if (h.status === 'fulfilled' && Array.isArray(h.value)) history = h.value;

      const matches = (text, q) => String(text || '').toLowerCase().includes(q);

      function renderAll() {
        const q = (searchInput.value || '').trim().toLowerCase();
        const searching = q.length > 0;

        favsBox.hidden = searching;
        if (!searching) {
          if (contacts === null) {
            emptyNote(favsList, 'Could not load favourites.');
          } else {
            const favs = contacts.filter(x => x.favorite).slice(0, 5);
            if (!favs.length) {
              emptyNote(favsList, 'No favourites yet. Star a contact to pin it here.', '/contacts', 'Open Contacts');
            } else {
              favsList.replaceChildren(...favs.map(x => contactRow(x, 'fav')));
            }
          }
        }

        resultsBox.hidden = !searching;
        if (searching) {
          if (contacts === null) {
            emptyNote(resultsList, 'Could not load contacts.');
          } else {
            const found = contacts.filter(x =>
              matches(x.name, q) || matches(x.voxora_id, q) || matches(x.category, q));
            if (!found.length) emptyNote(resultsList, 'No matching contacts.');
            else resultsList.replaceChildren(...found.map(x => contactRow(x, 'result')));
          }
        }

        if (history === null) {
          emptyNote(recentsList, 'Could not load recent calls.');
        } else {
          const list = history
            .filter(x => !searching || matches(x.peer_name, q))
            .slice(0, searching ? 10 : 6);
          if (!list.length) {
            emptyNote(recentsList, searching ? 'No matching calls.' : 'No calls recorded yet.');
          } else {
            recentsList.replaceChildren(...list.map((x, i) => callRow(x, i)));
          }
        }
      }

      searchInput.addEventListener('input', renderAll);
      renderAll();
    }

    const usageToggle = document.getElementById('voxora-usage-toggle');
    if (usageToggle) {
      usageToggle.addEventListener('click', () => {
        const open = usageToggle.getAttribute('aria-expanded') !== 'true';
        usageToggle.setAttribute('aria-expanded', String(open));
        document.querySelectorAll('.voxora-usage-collapsible').forEach(el => el.classList.toggle('is-open', open));
      });
    }

    if (compactMq.matches) startCompactHome();
    compactMq.addEventListener('change', e => { if (e.matches) startCompactHome(); });

    try {
      const end = formatDayKey(new Date());
      const startDt = new Date();
      startDt.setDate(startDt.getDate() - 6);
      const start = formatDayKey(startDt);

      const [allAnalytics, weekAnalytics, history] = await Promise.all([
        request('/api/call-analytics'),
        request(`/api/call-analytics?start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`),
        request('/api/call-history?limit=10'),
      ]);

      const duration = Number(allAnalytics.total_duration_seconds || 0);
      const dataMB = Number(allAnalytics.total_data_mb || 0);
      const avgDuration = Number(allAnalytics.average_duration_seconds || 0);

      setCard(
        0,
        String(allAnalytics.total_calls ?? 0),
        allAnalytics.total_calls ? 'Completed calls' : 'No completed calls yet'
      );
      setCard(
        1,
        `${(duration / 60).toFixed(1)}m`,
        allAnalytics.total_calls ? `Average ${(avgDuration / 60).toFixed(1)} min per call` : 'No duration data yet'
      );
      setCard(
        2,
        `${dataMB.toFixed(2)} MB`,
        allAnalytics.total_calls ? 'Sent + received call data' : 'No call data recorded'
      );

      const networkCard = summaryCards[3];
      if (networkCard) {
        const paragraphs = networkCard.querySelectorAll('p');
        if (!allAnalytics.has_data) {
          if (paragraphs[0]) {
            paragraphs[0].textContent = 'UNAVAILABLE';
            paragraphs[0].className = 'font-headline text-headline-lg text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums';
          }
          if (paragraphs[1]) {
            paragraphs[1].textContent = 'Appears after your first completed call';
          }
        } else {
          const loss = allAnalytics.average_packet_loss;
          const rtt = allAnalytics.average_rtt_ms;
          let quality = 'EXCELLENT';
          let colorClass = 'text-status-excellent';
          if ((loss != null && loss > 5) || (rtt != null && rtt > 300)) {
            quality = 'WEAK';
            colorClass = 'text-status-weak';
          } else if ((loss != null && loss > 2) || (rtt != null && rtt > 180)) {
            quality = 'FAIR';
            colorClass = 'text-status-good';
          }
          if (paragraphs[0]) {
            paragraphs[0].textContent = quality;
            paragraphs[0].className = `font-headline text-headline-lg ${colorClass} tabular-nums`;
          }
          if (paragraphs[1]) {
            paragraphs[1].textContent =
              `${rtt == null ? 'RTT —' : `RTT ${rtt} ms`} · ${loss == null ? 'Loss —' : `Loss ${loss}%`}`;
          }
        }
      }

      renderSevenDayChart(weekAnalytics);

      // Recent calls (includes completed, missed, rejected, failed, cancelled)
      const recent = document.getElementById('recent');
      const recentContainer = recent?.querySelector('#recent-calls-list');
      if (recentContainer) {
        recentContainer.replaceChildren();
        if (!Array.isArray(history) || history.length === 0) {
          showMessage(recentContainer, 'No calls recorded yet.');
        } else {
          const badgeStyle = status => {
            if (status === 'completed') return 'bg-status-excellent/15 text-status-excellent';
            if (status === 'missed' || status === 'rejected') return 'bg-status-weak/15 text-status-weak';
            return 'bg-status-very-weak/15 text-status-very-weak';
          };

          history.slice(0, 8).forEach(call => {
            const row = document.createElement('div');
            row.className = 'flex flex-wrap items-center justify-between gap-3 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant last:border-b-0';

            const details = document.createElement('div');
            details.className = 'flex flex-col gap-0.5';

            const topLine = document.createElement('div');
            topLine.className = 'flex items-center gap-2';

            const name = document.createElement('p');
            name.className = 'font-medium text-light-on-surface dark:text-dark-on-surface';
            name.textContent = call.peer_name || 'VOXORA contact';

            const statusBadge = document.createElement('span');
            statusBadge.className = `px-2 py-0.5 rounded-full font-label text-label-sm capitalize ${badgeStyle(call.status)}`;
            statusBadge.textContent = call.status || 'completed';

            topLine.append(name, statusBadge);

            const meta = document.createElement('p');
            meta.className = 'text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant';
            const date = call.started_at ? new Date(call.started_at).toLocaleString() : 'Date unavailable';
            const minutes = Math.floor(Number(call.duration_seconds || 0) / 60);
            const seconds = Number(call.duration_seconds || 0) % 60;
            meta.textContent = `${call.direction || 'Call'} · ${date} · ${minutes}m ${seconds}s`;

            details.append(topLine, meta);

            const right = document.createElement('div');
            right.className = 'flex items-center gap-3';

            const data = document.createElement('span');
            data.className = 'text-sm font-mono tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant';
            data.textContent = `${Number(call.data_mb || 0).toFixed(3)} MB`;

            const callAgain = document.createElement('a');
            callAgain.href = `/calling?to=${encodeURIComponent(call.peer_id)}&name=${encodeURIComponent(call.peer_name || 'VOXORA user')}`;
            callAgain.target = '_top';
            callAgain.className = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container';
            callAgain.innerHTML = '<span class="material-symbols-outlined text-body-md" aria-hidden="true">call</span><span>Call</span>';

            right.append(data, callAgain);
            row.append(details, right);
            recentContainer.appendChild(row);
          });
        }
      }
    } catch (error) {
      console.error('VOXORA dashboard data:', error);
    }
  });
})();
