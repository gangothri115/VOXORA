/* VOXORA Audio Settings: real device enumeration, real microphone level test,
 * real speaker test tone, and unified bitrate/network preferences. */
(() => {
  'use strict';
  const K_IN = 'voxora_audio_input';
  const K_OUT = 'voxora_audio_output';
  const K_PROC = 'voxora_audio_processing';
  const K_NET = 'voxora_network_settings';
  const $ = id => document.getElementById(id);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const MODE_BY_OPTION = ['', 'ultra-low', 'balanced', 'enhanced'];

  let stream = null;
  let ctx = null;
  let raf = 0;
  let testing = false;

  function notice(message, isError) {
    const box = $('audio-save-status');
    if (!box) return;
    box.classList.remove('hidden', 'border-status-excellent', 'border-status-very-weak');
    box.classList.add(isError ? 'border-status-very-weak' : 'border-status-excellent');
    const p = box.querySelector('p');
    if (p) p.textContent = message;
  }

  async function fillDevices() {
    const mic = $('mic-select');
    const spk = $('spk-select');
    if (!navigator.mediaDevices?.enumerateDevices) {
      notice('This browser cannot list audio devices.', true);
      return;
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const fill = (select, kind, saved) => {
      select.replaceChildren();
      const list = devices.filter(d => d.kind === kind);
      if (!list.length) {
        select.appendChild(new Option(kind === 'audioinput' ? 'No microphone found' : 'Default output', ''));
        return;
      }
      list.forEach((d, i) => select.appendChild(new Option(
        d.label || `${kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${i + 1}`,
        d.deviceId
      )));
      if (saved && list.some(d => d.deviceId === saved)) select.value = saved;
    };
    fill(mic, 'audioinput', localStorage.getItem(K_IN));
    fill(spk, 'audiooutput', localStorage.getItem(K_OUT));

    const labelsHidden = devices.some(d => d.kind === 'audioinput' && !d.label);
    if (labelsHidden) {
      const hint = $('mic-test-label');
      if (hint) hint.textContent = 'Allow microphone access (press Test) to see device names';
    }
    if (!('setSinkId' in HTMLMediaElement.prototype)) {
      spk.disabled = true;
      $('spk-status').textContent = 'Output selection is not supported by this browser (default output used)';
    }
  }

  function bars(level) {
    const meter = $('mic-meter');
    if (!meter) return;
    const on = Math.round(level * meter.children.length);
    [...meter.children].forEach((b, i) => {
      b.className = i < on
        ? (i > 8 ? 'h-full rounded-sm bg-status-weak' : 'h-full rounded-sm bg-status-excellent')
        : 'h-full rounded-sm bg-light-surface-container-highest dark:bg-dark-surface-container-highest';
    });
  }

  function stopMic() {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    stream = ctx = null;
    testing = false;
    bars(0);
    if ($('mic-db')) $('mic-db').textContent = '— dB';
    if ($('mic-test-label')) $('mic-test-label').textContent = 'Idle';
    if ($('mic-test-btn-text')) $('mic-test-btn-text').textContent = 'Test Microphone';
  }

  async function startMic() {
    const id = $('mic-select').value;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true });
    } catch (e) {
      const msg = e.name === 'NotAllowedError'
        ? 'Microphone permission denied. Allow it in your browser settings.'
        : e.name === 'NotFoundError'
          ? 'No microphone was found.'
          : 'Could not open the microphone: ' + e.message;
      notice(msg, true);
      stream = null;
      return;
    }
    await fillDevices();
    if (id) $('mic-select').value = id;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    testing = true;
    $('mic-test-btn-text').textContent = 'Stop Microphone Test';
    $('mic-test-label').textContent = 'Listening… speak now';
    const tick = () => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      const db = rms > 0 ? Math.max(-90, 20 * Math.log10(rms)) : -90;
      $('mic-db').textContent = `${Math.round(db)} dB`;
      bars(Math.min(1, Math.max(0, (db + 60) / 60)));
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  window.toggleMicTest = () => (testing ? stopMic() : startMic());

  window.testSpeaker = async () => {
    const status = $('spk-status');
    try {
      const actx = new (window.AudioContext || window.webkitAudioContext)();
      const dest = actx.createMediaStreamDestination();
      const osc = actx.createOscillator();
      const gain = actx.createGain();
      osc.frequency.value = 440;
      gain.gain.value = 0.15;
      osc.connect(gain);
      gain.connect(dest);
      const audio = new Audio();
      audio.srcObject = dest.stream;
      const out = $('spk-select').value;
      if (out && audio.setSinkId) await audio.setSinkId(out);
      await audio.play();
      status.textContent = 'Playing tone…';
      osc.start();
      osc.stop(actx.currentTime + 1.2);
      osc.onended = () => {
        status.textContent = 'Ready';
        audio.pause();
        actx.close().catch(() => {});
      };
    } catch (e) {
      status.textContent = 'Could not play: ' + e.message;
    }
  };

  window.saveAudioPrefs = () => {
    const mic = $('mic-select').value;
    const spk = $('spk-select').value;
    mic ? localStorage.setItem(K_IN, mic) : localStorage.removeItem(K_IN);
    spk ? localStorage.setItem(K_OUT, spk) : localStorage.removeItem(K_OUT);

    const boxes = document.querySelectorAll('[data-audio-proc]');
    const proc = {};
    boxes.forEach(b => { proc[b.dataset.audioProc] = b.checked; });
    localStorage.setItem(K_PROC, JSON.stringify(proc));

    const autoBox = document.querySelector('[data-audio-auto]');
    const select = $('bitrate-pref');
    const selectedMode = MODE_BY_OPTION[select?.selectedIndex || 0];
    const existing = read(K_NET, { auto: true, mode: 'ultra-low' });
    const auto = autoBox ? autoBox.checked : !selectedMode;
    const mode = selectedMode || existing.mode || 'ultra-low';
    localStorage.setItem(K_NET, JSON.stringify({ auto, mode }));

    const profileText = auto
      ? `Automatic adaptation (starting at ${mode})`
      : `Fixed ${mode} profile`;
    notice(`Saved on this browser (${profileText}). Applies to your active/next call.`);
  };

  document.addEventListener('DOMContentLoaded', async () => {
    $('audio-save-status')?.classList.add('hidden');
    $('mic-db').textContent = '— dB';
    bars(0);

    const names = {
      'Echo Cancellation': 'echoCancellation',
      'Noise Suppression': 'noiseSuppression',
      'Automatic Gain Control': 'autoGainControl',
    };
    const savedProc = read(K_PROC, {});
    let autoBox = null;

    document.querySelectorAll('main label').forEach(label => {
      const box = label.querySelector('input[type="checkbox"]');
      const title = label.querySelector('p')?.textContent.trim();
      if (!box) return;
      if (names[title]) {
        box.dataset.audioProc = names[title];
        box.checked = savedProc[names[title]] !== false;
      } else if (title === 'Automatic Bitrate Adjustment') {
        box.dataset.audioAuto = '1';
        autoBox = box;
      }
    });

    const net = read(K_NET, { auto: true, mode: 'ultra-low' });
    const select = $('bitrate-pref');
    const autoEnabled = net.auto !== false;
    if (autoBox) autoBox.checked = autoEnabled;

    if (select) {
      if (autoEnabled) {
        select.selectedIndex = 0;
      } else {
        const idx = MODE_BY_OPTION.indexOf(net.mode);
        select.selectedIndex = idx > 0 ? idx : 1;
      }

      select.addEventListener('change', () => {
        if (autoBox) autoBox.checked = select.selectedIndex === 0;
      });
    }

    if (autoBox && select) {
      autoBox.addEventListener('change', () => {
        if (autoBox.checked) {
          select.selectedIndex = 0;
        } else if (select.selectedIndex === 0) {
          const idx = MODE_BY_OPTION.indexOf(net.mode);
          select.selectedIndex = idx > 0 ? idx : 1;
        }
      });
    }

    try {
      await fillDevices();
    } catch (e) {
      notice('Could not list audio devices: ' + e.message, true);
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', () => fillDevices().catch(() => {}));
  });

  window.addEventListener('pagehide', stopMic);
})();
