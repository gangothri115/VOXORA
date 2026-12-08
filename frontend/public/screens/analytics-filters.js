(() => {
  'use strict';

  const init = () => {
    const group = document.querySelector('[aria-label="Date Range Filter"]');
    if (!group || group.dataset.voxoraReady) return;
    group.dataset.voxoraReady = 'yes';

    const buttons = [...group.querySelectorAll('button')];
    const ranges = ['today', '7', '30', 'custom'];
    buttons.forEach((b, i) => { b.dataset.range = ranges[i]; });

    const token = localStorage.getItem('voxora_access_token');
    const API = window.VOXORA_API_BASE ||
      (['localhost', '127.0.0.1'].includes(location.hostname)
        ? `${location.protocol}//${location.hostname}:8000`
        : location.origin);

    const $ = id => document.getElementById(id);
    let selected = '7';
    let fromDate = '';
    let toDate = '';

    // Remove unsupported bitrate cards from static template.
    document.querySelectorAll('main article').forEach(card => {
      const label = card.querySelector('p')?.textContent.trim();
      if (['Avg Upload Bitrate', 'Avg Download Bitrate'].includes(label)) {
        card.remove();
      }
    });

    const main = document.querySelector('main');
    let charts = $('voxora-real-charts');
    if (!charts) {
      charts = document.createElement('section');
      charts.id = 'voxora-real-charts';
      charts.className = 'grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg';
      charts.innerHTML = `
        <article class="p-gutter-lg rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-md">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-title text-title-lg">Daily Data Consumption</h2>
            <span id="voxora-daily-total" class="font-mono text-mono-sm text-light-secondary dark:text-dark-secondary tabular-nums">Loading…</span>
          </div>
          <div id="voxora-daily-bars" class="flex items-end gap-2 h-44 pt-4 border-b border-light-outline-variant dark:border-dark-outline-variant pb-2"></div>
        </article>
        <article class="p-gutter-lg rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-md">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-title text-title-lg">Call Outcomes Breakdown</h2>
            <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">All recorded attempts</span>
          </div>
          <div id="voxora-outcomes-grid" class="grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm"></div>
        </article>`;
      const old = [...main.querySelectorAll('section')].find(s =>
        s !== group.parentElement && s.querySelector('svg'));
      if (old) old.replaceWith(charts);
      else main.appendChild(charts);
    }

    let picker = $('voxora-date-picker');
    if (!picker) {
      picker = document.createElement('div');
      picker.id = 'voxora-date-picker';
      picker.className = 'hidden flex flex-wrap gap-3 items-end my-2';
      picker.innerHTML = `
        <label class="text-sm flex flex-col gap-1">From
          <input type="date" id="voxora-from" class="rounded-md px-3 py-2 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
        </label>
        <label class="text-sm flex flex-col gap-1">To
          <input type="date" id="voxora-to" class="rounded-md px-3 py-2 bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
        </label>
        <button id="voxora-apply" type="button"
          class="rounded-md px-4 py-2 bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md">Apply</button>
        <span id="voxora-range-err" class="hidden text-sm text-light-error dark:text-dark-error"></span>`;
      group.insertAdjacentElement('afterend', picker);

      $('voxora-apply').addEventListener('click', () => {
        fromDate = $('voxora-from').value;
        toDate = $('voxora-to').value;
        const err = $('voxora-range-err');
        if (!fromDate || !toDate || fromDate > toDate) {
          err.textContent = 'Select a valid start and end date.';
          err.classList.remove('hidden');
          return;
        }
        err.classList.add('hidden');
        fetchAndRender();
      });
    }

    function isoDate(d) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function computeRange() {
      const now = new Date();
      if (selected === 'today') {
        const d = isoDate(now);
        return { start: d, end: d, days: 1 };
      }
      if (selected === '7' || selected === '30') {
        const days = Number(selected);
        const startDt = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        startDt.setDate(startDt.getDate() - days + 1);
        return { start: isoDate(startDt), end: isoDate(now), days };
      }
      if (!fromDate || !toDate) return null;
      const diff = Math.floor((new Date(toDate) - new Date(fromDate)) / 86400000) + 1;
      return { start: fromDate, end: toDate, days: Math.min(31, Math.max(1, diff)) };
    }

    function updateButtons() {
      buttons.forEach(b => {
        const active = b.dataset.range === selected;
        b.setAttribute('aria-pressed', String(active));
      });
    }

    function renderAnalytics(data, range) {
      const count = Number(data.total_calls || 0);
      const seconds = Number(data.total_duration_seconds || 0);
      const mb = Number(data.total_data_mb || 0);
      const avgDur = Number(data.average_duration_seconds || 0);

      const values = [
        String(count),
        `${(avgDur / 60).toFixed(1)} min`,
        `${mb.toFixed(2)} MB`,
        `${seconds ? (mb / (seconds / 60)).toFixed(3) : '0.000'} MB`,
        data.average_packet_loss == null ? '—' : `${Number(data.average_packet_loss).toFixed(2)}%`,
        data.average_jitter_ms == null ? '—' : `${Number(data.average_jitter_ms).toFixed(1)} ms`,
        data.average_rtt_ms == null ? '—' : `${Number(data.average_rtt_ms).toFixed(1)} ms`,
      ];

      const cards = [...document.querySelectorAll('main > section:first-of-type article')];
      cards.slice(0, 7).forEach((card, i) => {
        const valueEl = card.querySelectorAll('p')[1];
        if (valueEl && values[i] !== undefined) valueEl.textContent = values[i];
      });

      $('voxora-daily-total').textContent =
        `${mb.toFixed(3)} MB total · ${count} completed call${count === 1 ? '' : 's'}`;

      const byDate = new Map();
      (data.daily_usage || []).forEach(item => {
        byDate.set(item.date, Number(item.data_mb || 0));
      });

      const first = new Date(range.start + 'T00:00:00');
      const buckets = Array.from({ length: range.days }, (_, i) => {
        const d = new Date(first);
        d.setDate(d.getDate() + i);
        const key = isoDate(d);
        return { date: key, amount: byDate.get(key) || 0 };
      });

      const max = Math.max(0.01, ...buckets.map(x => x.amount));
      const bars = $('voxora-daily-bars');
      bars.replaceChildren();

      if (!count) {
        const emptyNote = document.createElement('p');
        emptyNote.className = 'w-full text-center text-sm opacity-75 self-center';
        emptyNote.textContent = 'No completed calls in this date range.';
        bars.appendChild(emptyNote);
      } else {
        buckets.forEach((b, idx) => {
          const col = document.createElement('div');
          col.className = 'flex-1 h-full flex flex-col justify-end items-center gap-1 min-w-0';
          const bar = document.createElement('div');
          bar.className = 'voxora-bar-animate w-full rounded-t ' +
            (b.amount > 0 ? 'bg-teal' : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest');
          bar.style.height = `${b.amount > 0 ? Math.max(6, Math.round((b.amount / max) * 120)) : 3}px`;
          bar.style.animationDelay = `${Math.min(idx * 20, 300)}ms`;
          bar.title = `${b.date}: ${b.amount.toFixed(3)} MB`;
          const label = document.createElement('span');
          label.className = 'text-xs opacity-75';
          label.textContent = range.days > 10 ? b.date.slice(8) : b.date.slice(5);
          col.append(bar, label);
          bars.appendChild(col);
        });
      }

      const outcomesEl = $('voxora-outcomes-grid');
      if (outcomesEl) {
        const counts = data.outcome_counts || {};
        const defs = [
          ['completed', 'Completed', 'text-status-excellent'],
          ['missed', 'Missed', 'text-status-weak'],
          ['rejected', 'Rejected', 'text-status-weak'],
          ['cancelled', 'Cancelled', 'text-light-on-surface-variant dark:text-dark-on-surface-variant'],
          ['failed', 'Failed', 'text-status-very-weak'],
        ];
        outcomesEl.replaceChildren();
        defs.forEach(([key, title, cls]) => {
          const cell = document.createElement('div');
          cell.className = 'p-3 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant';
          const lbl = document.createElement('p');
          lbl.className = 'font-label text-label-sm opacity-75';
          lbl.textContent = title;
          const num = document.createElement('p');
          num.className = `font-headline text-headline-md tabular-nums ${cls}`;
          num.textContent = String(counts[key] ?? 0);
          cell.append(lbl, num);
          outcomesEl.appendChild(cell);
        });
      }
    }

    async function fetchAndRender() {
      updateButtons();
      if (!token) {
        window.voxoraNavigate?.('/authentication');
        return;
      }
      const range = computeRange();
      if (!range) return;

      $('voxora-daily-total').textContent = 'Loading…';
      try {
        const resp = await fetch(
          `${API}/api/call-analytics?start_date=${encodeURIComponent(range.start)}&end_date=${encodeURIComponent(range.end)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (resp.status === 401) {
          window.voxoraClearSession?.();
          window.voxoraNavigate?.('/authentication');
          return;
        }
        if (!resp.ok) throw new Error(`API error ${resp.status}`);
        const data = await resp.json();
        renderAnalytics(data, range);
      } catch (error) {
        console.error('VOXORA analytics:', error);
        $('voxora-daily-total').textContent = 'Unable to load call analytics.';
      }
    }

    group.addEventListener('click', event => {
      const button = event.target.closest('button[data-range]');
      if (!button) return;
      selected = button.dataset.range;
      if (selected === 'custom') {
        picker.classList.remove('hidden');
        updateButtons();
      } else {
        picker.classList.add('hidden');
        fetchAndRender();
      }
    });

    fetchAndRender();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
