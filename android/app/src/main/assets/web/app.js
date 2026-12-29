const state = {
  devices: [],
  apps: [],
  profile: { email: '', chips: [] },
  activeDeviceId: null,
  activeView: 'apps',
  padMode: 'touchpad',
  adbAvailable: false,
  standaloneApk: false,
  lanUrls: [],
  lastDiscovered: [],
  modalMode: 'edit'
};

const APP_LOGOS = {
  xbox: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#107c10"/><path d="M7.8 7.5c2.1 1 4.4 2.8 6.2 4.8 1.8-2 4.1-3.8 6.2-4.8" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round"/><path d="M8.5 21.2c1.4-2.8 3.3-5.2 5.5-7.2 2.2 2 4.1 4.4 5.5 7.2" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round"/></svg>`,
  plex: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#282a2d"/><path d="M9.5 6.5h4.8l5.2 7.5-5.2 7.5H9.5l5.2-7.5-5.2-7.5Z" fill="#e5a00d"/></svg>`,
  directv: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#00a8e0"/><path d="M9 9.5h4.5c3 0 5 1.8 5 4.5s-2 4.5-5 4.5H9v-9Z" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/><path d="M5.5 14h6.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  youtube: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect x="1" y="4.5" width="26" height="19" rx="6" fill="#ff0033"/><polygon points="11.5,9.5 19,14 11.5,18.5" fill="#ffffff"/></svg>`,
  netflix: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#141414"/><path d="M8.5 22V6h3.2l4.6 10.6V6h3.2v16h-3.2l-4.6-10.6V22H8.5Z" fill="#e50914"/></svg>`,
  luna: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#2b1b59"/><path d="M18.2 7.4a7.5 7.5 0 1 0 2.4 12.6 6.2 6.2 0 0 1-2.4-12.6Z" fill="#a78bfa"/><circle cx="19.5" cy="9.5" r="2" fill="#f3f4f6"/></svg>`,
  twitch: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M6.5 4h16v12.5l-4.2 4.2h-3.8l-3 3v-3H6.5V4Z" fill="#772ce8"/><rect x="11" y="8.5" width="2.2" height="5.5" rx="0.8" fill="#ffffff"/><rect x="16.2" y="8.5" width="2.2" height="5.5" rx="0.8" fill="#ffffff"/></svg>`,
  crunchyroll: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#f47521"/><circle cx="14.5" cy="14" r="7.2" fill="#ffffff"/><circle cx="16.4" cy="14" r="4.8" fill="#f47521"/><circle cx="13.2" cy="12" r="1.7" fill="#ffffff"/></svg>`,
  prime: `<svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#00a8e1"/><path d="M6.5 16.5c4.5 3.2 10.5 3.2 15 0" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/><path d="M19 15.2l3 1.1-1.3 2.9" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polygon points="11.5,8 17.5,11.2 11.5,14.4" fill="#ffffff"/></svg>`
};

const pendingCalls = new Map();
let reqSeq = 1;

window.__onAndroidResponse = function (reqId, ok, jsonStr) {
  const entry = pendingCalls.get(reqId);
  if (!entry) return;
  pendingCalls.delete(reqId);
  let data = {};
  try {
    data = JSON.parse(jsonStr || '{}');
  } catch {
    data = {};
  }
  if (ok) entry.resolve(data);
  else entry.reject(new Error(data.error || 'TV command failed'));
};

const els = {
  btnTvPicker: document.getElementById('btn-tv-picker'),
  liveDot: document.getElementById('live-dot'),
  activeTvName: document.getElementById('active-tv-name'),
  btnTopMirror: document.getElementById('btn-top-mirror'),
  btnPowerMenu: document.getElementById('btn-power-menu'),
  btnSettings: document.getElementById('btn-settings'),
  btnQuickMirror: document.getElementById('btn-quick-mirror'),
  btnQuickMultiview: document.getElementById('btn-quick-multiview'),
  btnQuickAllOff: document.getElementById('btn-quick-all-off'),
  stage: document.getElementById('stage'),
  feedbackBar: document.getElementById('feedback-bar'),
  appsGrid: document.getElementById('apps-grid'),
  touchpadZone: document.getElementById('touchpad-zone'),
  touchpadHint: document.getElementById('touchpad-hint'),
  dpadZone: document.getElementById('dpad-zone'),
  numpadZone: document.getElementById('numpad-zone'),
  chipsGrid: document.getElementById('chips-grid'),
  btnPasteClipboard: document.getElementById('btn-paste-clipboard'),
  btnToggleAddChip: document.getElementById('btn-toggle-add-chip'),
  chipForm: document.getElementById('chip-form'),
  chipLabel: document.getElementById('chip-label'),
  chipValue: document.getElementById('chip-value'),
  btnCancelChip: document.getElementById('btn-cancel-chip'),
  keyboardForm: document.getElementById('keyboard-form'),
  tvTextInput: document.getElementById('tv-text-input'),
  btnVoiceInput: document.getElementById('btn-voice-input'),
  pickerModal: document.getElementById('picker-modal'),
  btnClosePicker: document.getElementById('btn-close-picker'),
  tvList: document.getElementById('tv-list'),
  btnScan: document.getElementById('btn-scan'),
  btnAddTv: document.getElementById('btn-add-tv'),
  btnConnect: document.getElementById('btn-connect'),
  btnExportBackup: document.getElementById('btn-export-backup'),
  btnImportBackup: document.getElementById('btn-import-backup'),
  backupBox: document.getElementById('backup-box'),
  backupJson: document.getElementById('backup-json'),
  btnCloseBackup: document.getElementById('btn-close-backup'),
  btnApplyBackup: document.getElementById('btn-apply-backup'),
  lanInfo: document.getElementById('lan-info'),
  powerModal: document.getElementById('power-modal'),
  btnClosePower: document.getElementById('btn-close-power'),
  btnWakeTv: document.getElementById('btn-wake-tv'),
  btnOffTv: document.getElementById('btn-off-tv'),
  btnMultiview: document.getElementById('btn-multiview'),
  btnMirrorScreen: document.getElementById('btn-mirror-screen'),
  btnAllOff: document.getElementById('btn-all-off'),
  deviceModal: document.getElementById('device-modal'),
  deviceForm: document.getElementById('device-form'),
  modalTitle: document.getElementById('modal-title'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnCancelModal: document.getElementById('btn-cancel-modal'),
  btnDeleteTv: document.getElementById('btn-delete-tv'),
  btnFetchApps: document.getElementById('btn-fetch-apps'),
  devName: document.getElementById('dev-name'),
  devLocation: document.getElementById('dev-location'),
  devType: document.getElementById('dev-type'),
  devIp: document.getElementById('dev-ip'),
  devPort: document.getElementById('dev-port'),
  devMac: document.getElementById('dev-mac'),
  pskField: document.getElementById('psk-field'),
  devPsk: document.getElementById('dev-psk'),
  devDemo: document.getElementById('dev-demo'),
  setupTip: document.getElementById('setup-tip'),
  overridesList: document.getElementById('overrides-list'),
  installedAppsBox: document.getElementById('installed-apps-box'),
  scanModal: document.getElementById('scan-modal'),
  scanLocation: document.getElementById('scan-location'),
  btnCloseScan: document.getElementById('btn-close-scan'),
  btnRescan: document.getElementById('btn-rescan'),
  btnAddAllScan: document.getElementById('btn-add-all-scan'),
  btnDoneScan: document.getElementById('btn-done-scan'),
  scanResults: document.getElementById('scan-results')
};

function buzz() {
  if (window.AndroidBridge && window.AndroidBridge.vibrate) {
    window.AndroidBridge.vibrate();
  } else if (navigator.vibrate) {
    navigator.vibrate(10);
  }
}

function setFeedback(text, kind = '') {
  els.feedbackBar.textContent = text;
  els.feedbackBar.className = `toast${kind ? ` ${kind}` : ''}`;
}

function getActiveDevice() {
  return state.devices.find((d) => d.id === state.activeDeviceId) || state.devices[0] || null;
}

function api(url, method = 'GET', body = undefined) {
  if (window.AndroidBridge && window.AndroidBridge.call) {
    return new Promise((resolve, reject) => {
      const id = `r-${reqSeq++}`;
      pendingCalls.set(id, { resolve, reject });
      const payload = body !== undefined ? JSON.stringify(body) : '';
      window.AndroidBridge.call(id, method, url, payload);
    });
  }
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(url, opts).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  });
}

function renderHeader() {
  const dev = getActiveDevice();
  if (!dev) return;
  const isLive = Boolean(dev.ip && !dev.demoMode);
  els.activeTvName.textContent = dev.name;
  els.liveDot.className = `live-dot${isLive ? ' live' : ''}`;
  els.touchpadHint.textContent =
    dev.type === 'webos'
      ? '1-finger cursor \u00b7 2-finger scroll \u00b7 Tap to click'
      : 'Swipe to navigate \u00b7 Tap to select';
}

function protoLabel(type) {
  if (type === 'webos') return 'LG webOS';
  if (type === 'bravia') return 'Sony Bravia';
  if (type === 'roku') return 'Roku';
  if (type === 'samsung') return 'Samsung';
  return 'Fire TV / ADB';
}

function defaultPortForType(type) {
  if (type === 'webos') return 3001;
  if (type === 'bravia') return 80;
  if (type === 'roku') return 8060;
  if (type === 'samsung') return 8002;
  return 5555;
}

function renderTvList() {
  els.tvList.innerHTML = '';
  const groups = new Map();
  for (const dev of state.devices) {
    const loc = (dev.location || 'Home').trim() || 'Home';
    if (!groups.has(loc)) groups.set(loc, []);
    groups.get(loc).push(dev);
  }

  for (const [loc, list] of groups.entries()) {
    const heading = document.createElement('div');
    heading.className = 'loc-heading';
    heading.textContent = loc;
    els.tvList.appendChild(heading);

    for (const dev of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tv-row${dev.id === state.activeDeviceId ? ' active' : ''}`;

      const meta = document.createElement('div');
      meta.className = 'tv-row-meta';

      const name = document.createElement('span');
      name.className = 'tv-row-name';
      name.textContent = dev.name;

      const sub = document.createElement('span');
      sub.className = 'tv-row-sub tabular';
      const proto = protoLabel(dev.type);
      sub.textContent = dev.ip ? `${proto} \u00b7 ${dev.ip}` : `${proto} \u00b7 Demo Mode`;

      meta.append(name, sub);

      const status = document.createElement('span');
      status.className = 'tv-row-sub';
      status.textContent = dev.id === state.activeDeviceId ? 'Active' : '';

      btn.append(meta, status);
      btn.addEventListener('click', () => {
        state.activeDeviceId = dev.id;
        localStorage.setItem('tv-remotes:active', dev.id);
        api('/api/active', 'PUT', { deviceId: dev.id }).catch(() => {});
        renderAll();
        syncDefaultPadForDevice();
        els.pickerModal.close();
        setFeedback(`Switched to ${dev.name}`, 'ok');
        prewarmActiveDevice();
      });
      els.tvList.appendChild(btn);
    }
  }

  if (state.standaloneApk) {
    els.lanInfo.textContent = 'Standalone Android App \u00b7 Direct Wi-Fi';
  } else {
    const lanUrl = state.lanUrls.find((u) => !u.includes('localhost')) || state.lanUrls[0] || '';
    els.lanInfo.innerHTML = lanUrl ? `Phone URL: <code class="tabular">${lanUrl}</code>` : '';
  }
}

function renderApps() {
  const dev = getActiveDevice();
  els.appsGrid.innerHTML = '';
  for (const app of state.apps) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'app-key';
    btn.dataset.appId = app.id;

    const logoWrap = document.createElement('span');
    logoWrap.className = 'app-logo';
    logoWrap.innerHTML = APP_LOGOS[app.id] || '';

    const name = document.createElement('span');
    name.className = 'app-name';
    name.textContent = app.name;

    btn.append(logoWrap, name);

    const override = dev?.appOverrides?.[app.id];
    if (override) {
      const badge = document.createElement('span');
      badge.className = 'app-target-badge';
      badge.textContent = override.replace('_', ' ');
      btn.appendChild(badge);
    }

    btn.addEventListener('click', () => launchApp(app));
    els.appsGrid.appendChild(btn);
  }
}

function renderChips() {
  const chips = state.profile?.chips || [];
  els.chipsGrid.innerHTML = '';

  if (chips.length === 0) {
    return;
  }

  for (const chip of chips) {
    const wrap = document.createElement('div');
    wrap.className = 'chip-item';

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'chip-send';
    const title = document.createElement('span');
    title.className = 'chip-title';
    title.textContent = chip.label;
    const val = document.createElement('span');
    val.className = 'chip-val';
    val.textContent = chip.value;
    sendBtn.append(title, val);

    sendBtn.addEventListener('click', async () => {
      const dev = getActiveDevice();
      if (!dev) return;
      buzz();
      try {
        const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/text`, 'POST', {
          text: chip.value,
          submit: false
        });
        setFeedback(res.message || `Sent ${chip.label}`, 'ok');
      } catch (err) {
        setFeedback(err.message, 'error');
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'chip-del';
    delBtn.setAttribute('aria-label', `Remove ${chip.label}`);
    delBtn.textContent = '\u00d7';
    delBtn.addEventListener('click', async () => {
      const nextChips = chips.filter((c) => c.id !== chip.id);
      try {
        const res = await api('/api/profile', 'PUT', { chips: nextChips });
        state.profile = res.profile || { email: '', chips: nextChips };
        renderChips();
        setFeedback(`Removed "${chip.label}"`, 'ok');
      } catch (err) {
        setFeedback(err.message, 'error');
      }
    });

    wrap.append(sendBtn, delBtn);
    els.chipsGrid.appendChild(wrap);
  }
}

function renderAll() {
  renderHeader();
  renderTvList();
  renderApps();
  renderChips();
}

async function sendKey(action) {
  const dev = getActiveDevice();
  if (!dev) return;
  buzz();
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/key`, 'POST', { action });
    setFeedback(res.message || `Sent ${action}`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
}

async function launchApp(app) {
  const dev = getActiveDevice();
  if (!dev) return;
  buzz();
  setFeedback(`Launching ${app.name}...`);
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/launch`, 'POST', {
      appId: app.id
    });
    setFeedback(res.message || `Launched ${app.name}`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
}

function setActiveView(view) {
  state.activeView = view;
  els.stage.dataset.activeView = view;
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    const active = btn.dataset.view === view;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => setActiveView(btn.dataset.view));
});

// Touchpad gesture handling (LG Magic Cursor + 2-finger wheel scroll + Fire TV swipe)
const activePointers = new Map();
let padStart = null;
let padLast = null;
let padMoved = false;
let lastPointerSend = 0;

function sendPointer(kind, dx = 0, dy = 0) {
  const dev = getActiveDevice();
  if (!dev) return;
  api(`/api/devices/${encodeURIComponent(dev.id)}/pointer`, 'POST', { kind, dx, dy })
    .then((res) => {
      if (kind === 'click' && res.message) setFeedback(res.message, 'ok');
    })
    .catch((err) => setFeedback(err.message, 'error'));
}

els.touchpadZone.addEventListener('pointerdown', (e) => {
  els.touchpadZone.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 1) {
    padStart = { x: e.clientX, y: e.clientY };
    padLast = { x: e.clientX, y: e.clientY };
    padMoved = false;
  } else {
    padMoved = true;
    padLast = { x: e.clientX, y: e.clientY };
  }
});

els.touchpadZone.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId) || !padLast) return;
  const prev = activePointers.get(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  if (padStart && Math.hypot(e.clientX - padStart.x, e.clientY - padStart.y) > 10) {
    padMoved = true;
  }

  const dev = getActiveDevice();
  if (dev && dev.type === 'webos') {
    const now = performance.now();
    if (activePointers.size >= 2) {
      if (now - lastPointerSend >= 65 && Math.abs(dy) > 2) {
        lastPointerSend = now;
        sendPointer('scroll', 0, dy * 1.4);
      }
    } else if (now - lastPointerSend >= 45 && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) {
      lastPointerSend = now;
      sendPointer('move', dx * 1.6, dy * 1.6);
    }
  }
});

function handlePadEnd(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size > 0 || !padStart) return;
  const totalX = e.clientX - padStart.x;
  const totalY = e.clientY - padStart.y;
  const dev = getActiveDevice();

  if (!padMoved) {
    buzz();
    if (dev && dev.type === 'webos') sendPointer('click');
    else sendKey('ok');
  } else if (dev && dev.type !== 'webos') {
    const dist = Math.hypot(totalX, totalY);
    if (dist >= 24) {
      if (Math.abs(totalX) > Math.abs(totalY)) {
        sendKey(totalX > 0 ? 'right' : 'left');
      } else {
        sendKey(totalY > 0 ? 'down' : 'up');
      }
    }
  }

  padStart = null;
  padLast = null;
}

els.touchpadZone.addEventListener('pointerup', handlePadEnd);
els.touchpadZone.addEventListener('pointercancel', handlePadEnd);

function setPadMode(mode) {
  state.padMode = mode;
  els.touchpadZone.hidden = mode !== 'touchpad';
  els.dpadZone.hidden = mode !== 'dpad';
  els.numpadZone.hidden = mode !== 'numpad';
  document.querySelectorAll('.pad-mode-btn').forEach((btn) => {
    const active = btn.dataset.padMode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

document.querySelectorAll('.pad-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    buzz();
    setPadMode(btn.dataset.padMode);
  });
});

function syncDefaultPadForDevice() {
  const dev = getActiveDevice();
  if (!dev || state.padMode === 'numpad') return;
  setPadMode(dev.type === 'webos' ? 'touchpad' : 'dpad');
}

// Wire all static remote buttons (with press-and-hold auto-repeat for Vol, CH & D-Pad)
const REPEAT_ACTIONS = new Set(['vol_up', 'vol_down', 'ch_up', 'ch_down', 'up', 'down', 'left', 'right']);

function bindRepeatableButton(btn, action) {
  let delayTimer = null;
  let intervalTimer = null;
  let pointerHandled = false;

  const stop = () => {
    if (delayTimer) clearTimeout(delayTimer);
    if (intervalTimer) clearInterval(intervalTimer);
    delayTimer = null;
    intervalTimer = null;
  };

  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerHandled = true;
    sendKey(action);
    stop();
    delayTimer = setTimeout(() => {
      intervalTimer = setInterval(() => sendKey(action), 165);
    }, 340);
  });

  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointerleave', stop);
  btn.addEventListener('pointercancel', stop);

  // Preserve keyboard activation (Space / Enter) without double-firing on pointer clicks
  btn.addEventListener('click', () => {
    if (pointerHandled) {
      pointerHandled = false;
      return;
    }
    sendKey(action);
  });
}

document.querySelectorAll('[data-action]').forEach((btn) => {
  const action = btn.dataset.action;
  if (REPEAT_ACTIONS.has(action)) {
    bindRepeatableButton(btn, action);
  } else {
    btn.addEventListener('click', () => sendKey(action));
  }
});

// Pre-warm active TV socket silently when app opens, resumes, or switches TVs
function prewarmActiveDevice() {
  const dev = getActiveDevice();
  if (!dev || !dev.ip || dev.demoMode) return;
  // Avoid triggering unsolicited pairing popups on unpaired LG TVs
  if (dev.type === 'webos' && !dev.clientKey) return;
  api(`/api/devices/${encodeURIComponent(dev.id)}/connect`, 'POST').catch(() => {});
}

window.__onHardwareVolume = function (action) {
  if (action === 'vol_up' || action === 'vol_down') {
    sendKey(action);
  }
};

window.__onAppResume = function () {
  prewarmActiveDevice();
};

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) prewarmActiveDevice();
});

// Picker & Power sheets
els.btnTvPicker.addEventListener('click', () => {
  renderTvList();
  els.pickerModal.showModal();
});
els.btnClosePicker.addEventListener('click', () => els.pickerModal.close());

els.btnPowerMenu.addEventListener('click', () => els.powerModal.showModal());
els.btnClosePower.addEventListener('click', () => els.powerModal.close());

els.btnWakeTv.addEventListener('click', async () => {
  const dev = getActiveDevice();
  if (!dev) return;
  buzz();
  els.powerModal.close();
  setFeedback(`Waking ${dev.name}...`);
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/wake`, 'POST');
    setFeedback(res.message || `Sent Wake-on-LAN to ${dev.name}`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

els.btnOffTv.addEventListener('click', () => {
  els.powerModal.close();
  sendKey('power');
});

els.btnMultiview.addEventListener('click', () => {
  els.powerModal.close();
  sendKey('multiview');
});

els.btnPasteClipboard.addEventListener('click', async () => {
  const dev = getActiveDevice();
  if (!dev) return;
  buzz();
  let text = '';
  try {
    if (window.AndroidBridge && window.AndroidBridge.getClipboardText) {
      text = window.AndroidBridge.getClipboardText();
    } else if (navigator.clipboard && navigator.clipboard.readText) {
      text = await navigator.clipboard.readText();
    }
  } catch {
    setFeedback('Clipboard access blocked. Paste into the text box below instead.', 'error');
    return;
  }
  if (!text || !text.trim()) {
    setFeedback('Clipboard is empty.', 'error');
    return;
  }
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/text`, 'POST', {
      text: text.trim(),
      submit: false
    });
    setFeedback(res.message || 'Pasted clipboard to TV', 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

function triggerScreenMirror() {
  buzz();
  if (els.powerModal.open) els.powerModal.close();
  if (window.AndroidBridge && window.AndroidBridge.openScreenMirror) {
    window.AndroidBridge.openScreenMirror();
    setFeedback('Opened Smart View / Cast screen mirror', 'ok');
  } else {
    setFeedback('On your Z Fold 6, swipe down Quick Settings \u2192 tap Smart View to mirror.', 'ok');
  }
}

async function triggerAllOff() {
  buzz();
  if (els.powerModal.open) els.powerModal.close();
  setFeedback('Powering off all TVs...');
  try {
    const res = await api('/api/devices/all-off', 'POST');
    setFeedback(res.message || 'Sent Power Off to all TVs.', 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
}

els.btnAllOff.addEventListener('click', triggerAllOff);
els.btnQuickAllOff.addEventListener('click', triggerAllOff);
els.btnTopMirror.addEventListener('click', triggerScreenMirror);
els.btnQuickMirror.addEventListener('click', triggerScreenMirror);
els.btnMirrorScreen.addEventListener('click', triggerScreenMirror);
els.btnQuickMultiview.addEventListener('click', () => sendKey('multiview'));

els.btnConnect.addEventListener('click', async () => {
  const dev = getActiveDevice();
  if (!dev) return;
  els.pickerModal.close();
  setFeedback(`Connecting to ${dev.name}...`);
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/connect`, 'POST');
    setFeedback(res.message || 'Connected.', res.pairing ? '' : 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

// Quick-Fill Chips
els.btnToggleAddChip.addEventListener('click', () => {
  const willShow = els.chipForm.hidden;
  els.chipForm.hidden = !willShow;
  if (willShow) els.chipLabel.focus();
});

els.btnCancelChip.addEventListener('click', () => {
  els.chipForm.hidden = true;
  els.chipLabel.value = '';
  els.chipValue.value = '';
});

els.chipForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const label = els.chipLabel.value.trim();
  const value = els.chipValue.value.trim();
  if (!label || !value) return;

  const nextChips = [
    ...(state.profile?.chips || []),
    { id: `chip-${Date.now()}`, label, value }
  ];
  try {
    const res = await api('/api/profile', 'PUT', { chips: nextChips });
    state.profile = res.profile || { email: value, chips: nextChips };
    els.chipLabel.value = '';
    els.chipValue.value = '';
    els.chipForm.hidden = true;
    renderChips();
    setFeedback(`Saved quick-fill chip "${label}"`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

window.__onVoiceResult = async function (spokenText) {
  const text = String(spokenText || '').trim();
  if (!text) return;
  els.tvTextInput.value = text;
  const dev = getActiveDevice();
  if (!dev) return;
  buzz();
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/text`, 'POST', {
      text,
      submit: true
    });
    els.tvTextInput.value = '';
    setFeedback(res.message || `Sent "${text}"`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
};

els.btnVoiceInput.addEventListener('click', () => {
  buzz();
  if (window.AndroidBridge && window.AndroidBridge.startVoiceInput) {
    window.AndroidBridge.startVoiceInput();
    return;
  }
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    setFeedback('Voice dictation is available in the Android APK or Chrome.', 'error');
    return;
  }
  const rec = new SpeechRec();
  rec.lang = 'en-US';
  rec.interimResults = false;
  setFeedback('Listening...');
  rec.onresult = (ev) => {
    const spoken = ev.results?.[0]?.[0]?.transcript || '';
    if (spoken) window.__onVoiceResult(spoken);
  };
  rec.onerror = () => setFeedback('Voice recognition canceled.', 'error');
  rec.start();
});

els.keyboardForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dev = getActiveDevice();
  const text = els.tvTextInput.value;
  if (!dev || !text.trim()) return;
  buzz();
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/text`, 'POST', {
      text,
      submit: true
    });
    els.tvTextInput.value = '';
    setFeedback(res.message || 'Sent text', 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

// Settings & LAN Scan modals
function updateSetupTip(type) {
  els.pskField.hidden = type !== 'bravia';
  if (type === 'webos') {
    els.setupTip.innerHTML =
      '<strong>LG webOS:</strong> Enable <em>LG Connect Apps</em> and <em>Mobile TV On (Turn on via Wi-Fi)</em> in LG TV Settings so Wake-on-LAN and pairing both work.';
  } else if (type === 'bravia') {
    els.setupTip.innerHTML =
      '<strong>Sony Bravia:</strong> On your Sony TV go to <em>Settings &gt; Network &gt; Home network &gt; IP control &gt; Authentication</em> = <em>Normal and Pre-Shared Key</em>, set Pre-Shared Key (e.g. <code>0000</code>), and enter the same PSK above.';
  } else if (type === 'roku') {
    els.setupTip.innerHTML =
      '<strong>Roku TV / Stick:</strong> No pairing required! Just make sure <em>Settings &gt; System &gt; Advanced system settings &gt; Control by mobile apps</em> is set to Enabled (default).';
  } else if (type === 'samsung') {
    els.setupTip.innerHTML =
      '<strong>Samsung Smart TV:</strong> Enter the TV IP (port 8002) and tap Connect. Select <em>Allow</em> once on the TV screen.';
  } else {
    els.setupTip.innerHTML =
      '<strong>Fire TV / Android TV:</strong> Enable <em>ADB Debugging</em> / <em>Network Debugging</em> in Developer Options on your TV, then tap Connect.';
  }
}

function openDeviceModal(mode) {
  state.modalMode = mode;
  const dev = mode === 'edit' ? getActiveDevice() : null;

  els.modalTitle.textContent = mode === 'add' ? 'Add TV Remote' : 'Remote Settings';
  els.devName.value = dev ? dev.name : '';
  els.devLocation.value = dev ? dev.location || 'Home' : 'Home';
  els.devType.value = dev ? dev.type : 'webos';
  els.devIp.value = dev ? dev.ip : '';
  els.devPort.value = dev ? dev.port : 3001;
  els.devMac.value = dev ? dev.mac || '' : '';
  els.devPsk.value = dev ? dev.clientKey || '0000' : '0000';
  els.devDemo.checked = dev ? Boolean(dev.demoMode) : false;
  els.btnDeleteTv.hidden = mode === 'add' || state.devices.length <= 1;
  els.installedAppsBox.hidden = true;
  els.installedAppsBox.textContent = '';

  updateSetupTip(els.devType.value);

  els.overridesList.innerHTML = '';
  for (const app of state.apps) {
    const wrap = document.createElement('div');
    wrap.className = 'override-item';

    const label = document.createElement('label');
    label.className = 'field-label';
    label.htmlFor = `ovr-${app.id}`;
    label.textContent = app.name;

    const input = document.createElement('input');
    input.type = 'text';
    input.id = `ovr-${app.id}`;
    input.dataset.appId = app.id;
    input.value = dev?.appOverrides?.[app.id] || '';
    input.placeholder = app.id === 'xbox' ? 'Auto or HDMI_1' : 'Auto';

    wrap.append(label, input);
    els.overridesList.appendChild(wrap);
  }

  els.deviceModal.showModal();
}

async function runLanScan() {
  state.lastDiscovered = [];
  els.btnAddAllScan.hidden = true;
  els.scanResults.innerHTML =
    '<p class="overrides-help">Scanning local Wi-Fi for LG webOS &amp; Fire TV / Android TV...</p>';
  els.btnRescan.disabled = true;
  try {
    const res = await api('/api/discover', 'POST');
    const found = res.devices || [];
    state.lastDiscovered = found;

    if (found.length === 0) {
      els.scanResults.innerHTML =
        '<p class="overrides-help">No TVs responded automatically. Make sure TVs are awake on the same Wi-Fi, or add by IP.</p>';
      return;
    }

    els.btnAddAllScan.hidden = false;
    els.btnAddAllScan.textContent = `Add All TVs (${found.length})`;

    els.scanResults.innerHTML = '';
    for (const item of found) {
      const row = document.createElement('div');
      row.className = 'scan-item';

      const meta = document.createElement('div');
      meta.className = 'scan-item-meta';

      const name = document.createElement('span');
      name.className = 'scan-item-name';
      name.textContent = item.name;

      const sub = document.createElement('span');
      sub.className = 'scan-item-sub tabular';
      sub.textContent = `${protoLabel(item.type)} \u00b7 ${item.ip}:${item.port}`;

      meta.append(name, sub);

      const targetLoc = (els.scanLocation.value || 'Home').trim().toLowerCase();
      const macMatch = item.mac
        ? state.devices.find((d) => d.mac && d.mac.toUpperCase() === item.mac.toUpperCase())
        : null;
      const ipMatch = state.devices.find(
        (d) =>
          d.ip === item.ip &&
          d.type === item.type &&
          ((d.location || 'Home').trim().toLowerCase() === targetLoc)
      );
      const alreadySaved = Boolean(ipMatch || (macMatch && macMatch.ip === item.ip));
      const needsIpUpdate = Boolean(macMatch && macMatch.ip !== item.ip);

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = alreadySaved ? 'btn-ghost btn-sm' : 'btn-primary btn-sm';
      useBtn.textContent = alreadySaved ? 'Saved' : needsIpUpdate ? 'Update IP' : 'Add';
      useBtn.disabled = alreadySaved;
      useBtn.addEventListener('click', async () => {
        try {
          const created = await api('/api/devices', 'POST', {
            name: item.name,
            type: item.type,
            location: (els.scanLocation.value || 'Home').trim() || 'Home',
            ip: item.ip,
            port: item.port,
            mac: item.mac || '',
            demoMode: false
          });
          state.devices = created.devices;
          state.activeDeviceId = created.device.id;
          renderAll();
          useBtn.textContent = 'Saved';
          useBtn.disabled = true;
          useBtn.className = 'btn-ghost btn-sm';
          setFeedback(
            created.updatedIp
              ? `Updated ${created.device.name} to ${item.ip}`
              : created.duplicate
                ? `Already saved as ${created.device.name}`
                : `Added ${item.name}`,
            'ok'
          );
        } catch (err) {
          setFeedback(err.message, 'error');
        }
      });

      row.append(meta, useBtn);
      els.scanResults.appendChild(row);
    }
  } catch (err) {
    els.scanResults.innerHTML = `<p class="overrides-help">${err.message}</p>`;
  } finally {
    els.btnRescan.disabled = false;
  }
}

els.btnSettings.addEventListener('click', () => openDeviceModal('edit'));
els.btnAddTv.addEventListener('click', () => {
  els.pickerModal.close();
  openDeviceModal('add');
});
els.btnCloseModal.addEventListener('click', () => els.deviceModal.close());
els.btnCancelModal.addEventListener('click', () => els.deviceModal.close());

els.btnScan.addEventListener('click', () => {
  els.pickerModal.close();
  els.scanModal.showModal();
  runLanScan();
});
els.btnCloseScan.addEventListener('click', () => els.scanModal.close());
els.btnDoneScan.addEventListener('click', () => els.scanModal.close());
els.btnRescan.addEventListener('click', runLanScan);

els.btnAddAllScan.addEventListener('click', async () => {
  if (!state.lastDiscovered.length) return;
  els.btnAddAllScan.disabled = true;
  const location = (els.scanLocation.value || 'Home').trim() || 'Home';
  try {
    const res = await api('/api/devices/bulk', 'POST', {
      devices: state.lastDiscovered,
      location
    });
    state.devices = res.devices || state.devices;
    if (res.added && res.added.length > 0) state.activeDeviceId = res.added[0].id;
    renderAll();
    els.scanModal.close();
    const addedCount = res.added ? res.added.length : 0;
    const updCount = res.updated ? res.updated.length : 0;
    const msg =
      addedCount > 0 || updCount > 0
        ? `Added ${addedCount}, updated ${updCount} in ${location}`
        : `All discovered TVs already saved in ${location}`;
    setFeedback(msg, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  } finally {
    els.btnAddAllScan.disabled = false;
  }
});

els.devType.addEventListener('change', () => {
  const type = els.devType.value;
  if (!els.devPort.value || ['3001', '5555', '8060', '8002', '80'].includes(els.devPort.value)) {
    els.devPort.value = defaultPortForType(type);
  }
  updateSetupTip(type);
});

els.btnExportBackup.addEventListener('click', async () => {
  try {
    const data = await api('/api/backup');
    const json = JSON.stringify(data, null, 2);
    els.backupJson.value = json;
    els.backupBox.hidden = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).catch(() => {});
    }
    setFeedback('Backup exported (copied to clipboard).', 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

els.btnImportBackup.addEventListener('click', () => {
  els.backupJson.value = '';
  els.backupBox.hidden = false;
  els.backupJson.focus();
});

els.btnCloseBackup.addEventListener('click', () => {
  els.backupBox.hidden = true;
});

els.btnApplyBackup.addEventListener('click', async () => {
  const raw = els.backupJson.value.trim();
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    const res = await api('/api/backup', 'POST', parsed);
    state.devices = res.devices || state.devices;
    state.profile = res.profile || state.profile;
    state.activeDeviceId = state.devices[0]?.id || null;
    els.backupBox.hidden = true;
    els.pickerModal.close();
    renderAll();
    setFeedback(`Restored ${state.devices.length} TV remotes & Quick-Fill chips.`, 'ok');
  } catch (err) {
    setFeedback(`Restore failed: ${err.message}`, 'error');
  }
});

els.btnFetchApps.addEventListener('click', async () => {
  const dev = getActiveDevice();
  if (!dev) return;
  els.btnFetchApps.disabled = true;
  els.installedAppsBox.hidden = false;
  els.installedAppsBox.textContent = 'Reading installed apps...';
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}/apps`);
    const list = res.apps || [];
    els.installedAppsBox.textContent =
      list.length > 0
        ? list.map((a) => (a.title && a.title !== a.id ? `${a.title}: ${a.id}` : a.id)).join('\n')
        : 'No apps returned.';
  } catch (err) {
    els.installedAppsBox.textContent = err.message;
  } finally {
    els.btnFetchApps.disabled = false;
  }
});

els.deviceForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const overrides = {};
  els.overridesList.querySelectorAll('input[data-app-id]').forEach((input) => {
    const val = input.value.trim();
    if (val) overrides[input.dataset.appId] = val;
  });

  const payload = {
    name: els.devName.value.trim(),
    location: (els.devLocation.value || 'Home').trim() || 'Home',
    type: els.devType.value,
    ip: els.devIp.value.trim(),
    port: Number(els.devPort.value) || defaultPortForType(els.devType.value),
    mac: els.devMac.value.trim(),
    demoMode: els.devDemo.checked,
    appOverrides: overrides
  };
  if (els.devType.value === 'bravia') {
    payload.clientKey = els.devPsk.value.trim() || '0000';
  }

  try {
    if (state.modalMode === 'add') {
      const res = await api('/api/devices', 'POST', payload);
      state.devices = res.devices;
      state.activeDeviceId = res.device.id;
      setFeedback(
        res.updatedIp
          ? `Updated IP for "${res.device.name}"`
          : res.duplicate
            ? `Already saved as "${res.device.name}"`
            : `Added "${res.device.name}"`,
        'ok'
      );
    } else {
      const dev = getActiveDevice();
      const res = await api(`/api/devices/${encodeURIComponent(dev.id)}`, 'PUT', payload);
      state.devices = res.devices;
      setFeedback(`Saved "${res.device.name}"`, 'ok');
    }
    renderAll();
    els.deviceModal.close();
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

els.btnDeleteTv.addEventListener('click', async () => {
  const dev = getActiveDevice();
  if (!dev || state.devices.length <= 1) return;
  try {
    const res = await api(`/api/devices/${encodeURIComponent(dev.id)}`, 'DELETE');
    state.devices = res.devices;
    state.activeDeviceId = state.devices[0]?.id || null;
    renderAll();
    els.deviceModal.close();
    setFeedback(`Deleted "${dev.name}"`, 'ok');
  } catch (err) {
    setFeedback(err.message, 'error');
  }
});

document.addEventListener('keydown', (e) => {
  if (els.deviceModal.open || els.scanModal.open || els.pickerModal.open || els.powerModal.open) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const map = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'ok',
    Backspace: 'back',
    Escape: 'back',
    '+': 'vol_up',
    '=': 'vol_up',
    '-': 'vol_down',
    m: 'mute',
    M: 'mute',
    ' ': 'play_pause',
    '0': 'num_0',
    '1': 'num_1',
    '2': 'num_2',
    '3': 'num_3',
    '4': 'num_4',
    '5': 'num_5',
    '6': 'num_6',
    '7': 'num_7',
    '8': 'num_8',
    '9': 'num_9'
  };

  const action = map[e.key];
  if (action) {
    e.preventDefault();
    sendKey(action);
  }
});

async function init() {
  try {
    const data = await api('/api/state');
    state.devices = data.devices || [];
    state.apps = data.apps || [];
    state.profile = data.profile || { email: '', chips: [] };
    state.adbAvailable = Boolean(data.adbAvailable);
    state.standaloneApk = Boolean(data.standaloneApk);
    state.lanUrls = data.lanUrls || [];

    const savedId = localStorage.getItem('tv-remotes:active');
    const exists = state.devices.some((d) => d.id === savedId);
    state.activeDeviceId = exists ? savedId : state.devices[0]?.id || null;

    renderAll();
    syncDefaultPadForDevice();
    if (state.activeDeviceId) {
      api('/api/active', 'PUT', { deviceId: state.activeDeviceId }).catch(() => {});
    }
    prewarmActiveDevice();
  } catch (err) {
    setFeedback(`Failed to load: ${err.message}`, 'error');
  }
}

init();
