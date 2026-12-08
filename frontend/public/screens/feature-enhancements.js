(() => {
  'use strict';

  const API = window.VOXORA_API_BASE ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? `${location.protocol}//${location.hostname}:8000`
      : location.origin);
  const token = localStorage.getItem('voxora_access_token');
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  if (!token) {
    window.voxoraNavigate?.('/authentication');
    return;
  }

  const request = async path => {
    const r = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (r.status === 401) {
      window.voxoraClearSession?.();
      window.voxoraNavigate?.('/authentication');
      throw new Error('Session expired. Please sign in again.');
    }
    if (!r.ok) throw new Error(`Request failed: ${r.status}`);
    return r.json();
  };

  async function setupAI() {
    const log = $('#chat-log');
    const form = $('#ai-diagnostics-form') || $('main form');
    const input = $('#ai-input');
    const headerStatus = $('#ai-telemetry-status');
    if (!log || !form || !input) return;

    let analytics = null;
    let loadError = null;
    try {
      analytics = await request('/api/call-analytics');
    } catch (error) {
      console.error('AI telemetry:', error);
      loadError = error;
    }

    const number = (value, digits = 1) =>
      value == null ? 'Not recorded' : Number(value).toFixed(digits);

    if (headerStatus) {
      if (loadError) {
        headerStatus.textContent = 'Telemetry unavailable';
      } else if (analytics?.has_data) {
        headerStatus.textContent = `Local rule-based diagnostics · ${analytics.total_calls} completed call${analytics.total_calls === 1 ? '' : 's'}`;
      } else {
        headerStatus.textContent = 'Local rule-based diagnostics · No completed calls yet';
      }
    }

    const metricCards = $$('article', document.querySelector('main'));
    const networkCard = metricCards.find(card => card.textContent.includes('Network Condition Summary'));

    if (networkCard) {
      const badge = $('span', networkCard);
      const values = $$('p', networkCard);
      const setMetric = (idx, text) => {
        if (values[idx]) values[idx].textContent = text;
      };

      if (loadError) {
        if (badge) badge.textContent = 'ERROR';
      } else if (analytics?.has_data) {
        const loss = analytics.average_packet_loss;
        const rtt = analytics.average_rtt_ms;
        let label = 'EXCELLENT';
        let dotColor = 'bg-status-excellent';
        if ((loss != null && loss > 5) || (rtt != null && rtt > 300)) {
          label = 'WEAK';
          dotColor = 'bg-status-weak';
        } else if ((loss != null && loss > 2) || (rtt != null && rtt > 180)) {
          label = 'FAIR';
          dotColor = 'bg-status-good';
        }
        if (badge) {
          badge.replaceChildren();
          const dot = document.createElement('span');
          dot.className = `w-2 h-2 rounded-full ${dotColor}`;
          badge.append(dot, document.createTextNode(label));
        }
        // p elements are [label, val, label, val, label, val]
        setMetric(1, `${number(analytics.average_rtt_ms)} ms`);
        setMetric(3, `${number(analytics.average_jitter_ms)} ms`);
        setMetric(5, `${number(analytics.average_packet_loss, 2)}%`);
      } else {
        if (badge) badge.textContent = 'NO DATA';
        setMetric(1, 'Not recorded');
        setMetric(3, 'Not recorded');
        setMetric(5, 'Not recorded');
      }
    }

    const insight = metricCards.find(card => card.textContent.includes('Data Consumption Insight'));
    if (insight) {
      const p = $('p', insight);
      if (p) {
        p.textContent = loadError
          ? 'Could not retrieve recorded call telemetry.'
          : analytics?.has_data
            ? `Recorded total usage: ${number(analytics.total_data_mb, 3)} MB across ${analytics.total_calls} completed call${analytics.total_calls === 1 ? '' : 's'}.`
            : 'No completed-call telemetry is available yet.';
      }
    }

    log.replaceChildren();
    const intro = document.createElement('p');
    intro.className = 'text-sm opacity-80';
    intro.textContent = loadError
      ? 'Could not load recorded call telemetry. General WebRTC troubleshooting questions still work.'
      : analytics?.has_data
        ? `Analyzed ${analytics.total_calls} completed calls using local rules (no external LLM is connected). Ask about packet loss, jitter, RTT, duration, data usage, or common call issues.`
        : 'No completed call records are available yet. Make a call and end it normally to collect telemetry, or ask general call troubleshooting questions.';
    log.appendChild(intro);

    function troubleshoot(q) {
      if (/mic|permission|denied|can.?t hear|no sound|silent/.test(q)) {
        return 'Microphone checks: (1) allow microphone access for this site in your browser settings, (2) open Audio Settings, pick the right input, and run Test Microphone to verify a live level, (3) ensure no other app holds exclusive mic access. (General local guidance.)';
      }
      if (/echo|feedback/.test(q)) {
        return 'Echo usually comes from speakers feeding back into a microphone. Use headphones and keep Echo Cancellation enabled in Audio Settings. (General local guidance.)';
      }
      if (/connect|fail|turn|firewall|stun|relay|ice|cannot call|can.?t call/.test(q)) {
        return 'If calls fail to connect: verify both users are online and signed in, check whether a TURN relay server is configured (STUN alone cannot traverse symmetric NATs/strict firewalls), and check browser console ICE logs. (General local guidance.)';
      }
      if (/browser|chrome|firefox|safari|support/.test(q)) {
        return 'VOXORA uses WebRTC on modern Chrome, Firefox, Edge, and Safari over HTTPS (or localhost). Speaker output device selection (setSinkId) depends on browser support. (General local guidance.)';
      }
      return null;
    }

    function answer(question) {
      const help = troubleshoot(question.toLowerCase());
      if (help) return help;
      if (!analytics?.has_data) {
        return 'There is not enough recorded call data to analyze your network yet. Complete a VOXORA call first; I will then report your saved telemetry.';
      }

      const q = question.toLowerCase();
      const loss = analytics.average_packet_loss;
      const jitter = analytics.average_jitter_ms;
      const rtt = analytics.average_rtt_ms;
      const mb = analytics.total_data_mb;
      const duration = analytics.average_duration_seconds;

      if (/packet|loss/.test(q)) {
        return `Average packet loss across saved calls is ${number(loss, 2)}%. ${loss == null ? 'Packet-loss data was not recorded.' : loss > 5 ? 'This is high and may cause choppy audio.' : loss > 2 ? 'This may slightly affect clarity.' : 'This is within a low range.'}`;
      }
      if (/jitter/.test(q)) {
        return `Average recorded jitter is ${number(jitter)} ms. Values above ~30 ms can make playback less steady.`;
      }
      if (/rtt|latency|delay|ping/.test(q)) {
        return `Average recorded round-trip time is ${number(rtt)} ms. Higher RTT increases conversational delay.`;
      }
      if (/data|usage|consum|mb|bandwidth/.test(q)) {
        return `Your saved calls used ${number(mb, 3)} MB in total across ${analytics.total_calls} completed calls.`;
      }
      if (/duration|long|time/.test(q)) {
        return `Average completed call duration is ${number(duration / 60)} minutes across ${analytics.total_calls} saved calls.`;
      }
      if (/summary|overall|health|network|diagnos/.test(q)) {
        return `Telemetry summary: ${analytics.total_calls} completed calls, ${number(mb, 3)} MB total data, ${number(loss, 2)}% packet loss, ${number(jitter)} ms jitter, and ${number(rtt)} ms RTT.`;
      }
      return 'I can summarize your recorded packet loss, jitter, RTT, call duration, and data usage, or help troubleshoot mic, echo, and connection issues.';
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const question = input.value.trim();
      if (!question) return;

      const userMessage = document.createElement('div');
      userMessage.className = 'self-end max-w-[90%] rounded-xl bg-light-primary dark:bg-dark-primary px-4 py-3 text-light-on-primary dark:text-dark-on-primary text-sm break-words';
      userMessage.textContent = question;

      const reply = document.createElement('div');
      reply.className = 'self-start max-w-[95%] rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 text-sm leading-relaxed break-words';
      reply.textContent = answer(question);

      log.append(userMessage, reply);
      input.value = '';
      reply.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (location.pathname.includes('ai-assistant')) setupAI();
  });
})();
