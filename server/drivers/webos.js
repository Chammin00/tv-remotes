import { SimpleWebSocket } from './wsClient.js';

const WEBOS_MANIFEST = {
  manifestVersion: 1,
  appVersion: '1.1',
  signed: {
    created: '20140509',
    appId: 'com.lge.test',
    vendorId: 'com.lge',
    localizedAppNames: {
      '': 'TV Remotes',
      'en-US': 'TV Remotes'
    },
    localizedVendorNames: {
      '': 'TV Remotes'
    },
    permissions: [
      'TEST_SECURE',
      'CONTROL_INPUT_TEXT',
      'CONTROL_MOUSE_AND_KEYBOARD',
      'READ_INSTALLED_APPS',
      'READ_LGE_SDX',
      'READ_NOTIFICATIONS',
      'SEARCH',
      'WRITE_SETTINGS',
      'WRITE_NOTIFICATION_ALERT',
      'CONTROL_POWER',
      'READ_CURRENT_CHANNEL',
      'READ_RUNNING_APPS',
      'READ_UPDATE_INFO',
      'UPDATE_FROM_REMOTE_APP',
      'READ_LGE_TV_INPUT_EVENTS',
      'READ_TV_CURRENT_TIME'
    ],
    serial: '2f930e2d2cfe083771f68e4fe7bb07'
  },
  permissions: [
    'LAUNCH',
    'LAUNCH_WEBAPP',
    'APP_TO_APP',
    'CLOSE',
    'TEST_OPEN',
    'TEST_PROTECTED',
    'CONTROL_AUDIO',
    'CONTROL_DISPLAY',
    'CONTROL_INPUT_JOYSTICK',
    'CONTROL_INPUT_MEDIA_RECORDING',
    'CONTROL_INPUT_MEDIA_PLAYBACK',
    'CONTROL_INPUT_TV',
    'CONTROL_POWER',
    'READ_APP_STATUS',
    'READ_CURRENT_CHANNEL',
    'READ_INPUT_DEVICE_LIST',
    'READ_NETWORK_STATE',
    'READ_RUNNING_APPS',
    'READ_TV_CHANNEL_LIST',
    'WRITE_NOTIFICATION_TOAST',
    'READ_POWER_STATE',
    'READ_COUNTRY_INFO',
    'CONTROL_INPUT_TEXT',
    'CONTROL_MOUSE_AND_KEYBOARD',
    'READ_INSTALLED_APPS'
  ],
  signatures: [
    {
      signatureVersion: 1,
      signature:
        'eyJhbGdvcml0aG0iOiJSU0EtU0hBMjU2Iiwia2V5SWQiOiJ0ZXN0LXNpZ25pbmctY2VydCIsInNpZ25hdHVyZVZlcnNpb24iOjF9'
    }
  ]
};

const POINTER_BUTTONS = {
  up: 'UP',
  down: 'DOWN',
  left: 'LEFT',
  right: 'RIGHT',
  ok: 'ENTER',
  back: 'BACK',
  home: 'HOME',
  menu: 'MENU',
  exit: 'EXIT',
  play: 'PLAY',
  pause: 'PAUSE',
  rewind: 'REWIND',
  fast_forward: 'FASTFORWARD',
  vol_up: 'VOLUMEUP',
  vol_down: 'VOLUMEDOWN',
  mute: 'MUTE',
  num_0: '0',
  num_1: '1',
  num_2: '2',
  num_3: '3',
  num_4: '4',
  num_5: '5',
  num_6: '6',
  num_7: '7',
  num_8: '8',
  num_9: '9'
};

class WebOSSession {
  constructor(device, onClientKey) {
    this.device = device;
    this.onClientKey = onClientKey;
    this.ws = null;
    this.pointerWs = null;
    this.registered = false;
    this.reqCounter = 1;
    this.pending = new Map();
    this.launchPointsCache = null;
    this.muted = false;
    this.playing = true;
    this.connectPromise = null;
  }

  isOpen() {
    return this.ws && this.ws.readyState === 1 && this.registered;
  }

  async connect() {
    if (this.isOpen()) return { connected: true, pairing: false };
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = this._connectWithFallback().finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
  }

  async _connectWithFallback() {
    const ip = this.device.ip;
    if (!ip) {
      throw new Error('Enter the LG webOS TV IP address in Remote Settings first.');
    }

    const preferredPort = Number(this.device.port) || 3001;
    const urls =
      preferredPort === 3000
        ? [`ws://${ip}:3000`, `wss://${ip}:3001`]
        : [`wss://${ip}:${preferredPort}`, `ws://${ip}:3000`];

    let lastErr = null;
    for (const url of urls) {
      try {
        return await this._connectUrl(url);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`Could not connect to LG webOS TV at ${ip}`);
  }

  _connectUrl(url) {
    return new Promise((resolve, reject) => {
      this.close();
      const ws = new SimpleWebSocket(url, { rejectUnauthorized: false, timeoutMs: 5000 });
      this.ws = ws;
      let settled = false;

      const fail = (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      ws.once('error', (err) => fail(err));
      ws.once('close', () => {
        this.registered = false;
        this._rejectAllPending(new Error('LG TV connection closed'));
        if (!settled) fail(new Error('LG TV closed connection before pairing completed'));
      });

      ws.once('open', () => {
        const regId = `reg-${this.reqCounter++}`;
        const registerPayload = {
          forcePairing: false,
          pairingType: 'PROMPT',
          manifest: WEBOS_MANIFEST
        };
        if (this.device.clientKey) {
          registerPayload['client-key'] = this.device.clientKey;
        }

        const pairTimeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve({
              connected: false,
              pairing: true,
              message: 'Pairing prompt sent to your LG TV. Select "Accept" on the TV screen.'
            });
          }
        }, 3500);

        ws.on('message', (raw) => {
          let msg;
          try {
            msg = JSON.parse(raw);
          } catch {
            return;
          }

          if (msg.id === regId) {
            if (msg.type === 'registered') {
              clearTimeout(pairTimeout);
              this.registered = true;
              const newKey = msg.payload?.['client-key'];
              if (newKey && newKey !== this.device.clientKey) {
                this.device.clientKey = newKey;
                this.onClientKey?.(newKey);
              }
              if (!settled) {
                settled = true;
                resolve({
                  connected: true,
                  pairing: false,
                  message: `Connected to ${this.device.name} (${this.device.ip}).`
                });
              }
            } else if (msg.type === 'error') {
              clearTimeout(pairTimeout);
              fail(new Error(msg.error || 'LG TV rejected pairing request'));
            }
            return;
          }

          const waiter = this.pending.get(msg.id);
          if (waiter) {
            this.pending.delete(msg.id);
            clearTimeout(waiter.timer);
            if (msg.type === 'error') {
              waiter.reject(new Error(msg.error || 'LG webOS command error'));
            } else {
              waiter.resolve(msg.payload || {});
            }
          }
        });

        ws.send(
          JSON.stringify({
            id: regId,
            type: 'register',
            payload: registerPayload
          })
        );
      });
    });
  }

  async request(uri, payload = undefined) {
    const conn = await this.connect();
    if (conn.pairing) {
      throw new Error(conn.message);
    }
    return new Promise((resolve, reject) => {
      const id = `cmd-${this.reqCounter++}`;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LG TV timed out on ${uri}`));
      }, 6000);
      this.pending.set(id, { resolve, reject, timer });
      const msg = { id, type: 'request', uri };
      if (payload !== undefined) msg.payload = payload;
      this.ws.send(JSON.stringify(msg));
    });
  }

  async ensurePointerSocket() {
    if (this.pointerWs && this.pointerWs.readyState === 1) {
      return this.pointerWs;
    }
    const res = await this.request('ssap://com.webos.service.networkinput/getPointerInputSocket');
    const socketPath = res?.socketPath;
    if (!socketPath) {
      throw new Error('LG TV did not return a pointer input socket.');
    }
    return new Promise((resolve, reject) => {
      const pws = new SimpleWebSocket(socketPath, { rejectUnauthorized: false, timeoutMs: 5000 });
      pws.once('open', () => {
        this.pointerWs = pws;
        resolve(pws);
      });
      pws.once('error', (err) => reject(err));
      pws.once('close', () => {
        if (this.pointerWs === pws) this.pointerWs = null;
      });
    });
  }

  async sendPointerButton(name) {
    const pws = await this.ensurePointerSocket();
    pws.send(`type:button\nname:${name}\n\n`);
  }

  async sendPointerMove(dx, dy) {
    const pws = await this.ensurePointerSocket();
    pws.send(`type:move\ndx:${Math.round(dx)}\ndy:${Math.round(dy)}\ndown:0\n\n`);
  }

  async sendPointerClick() {
    const pws = await this.ensurePointerSocket();
    pws.send('type:click\n\n');
  }

  async sendPointerScroll(dx, dy) {
    const pws = await this.ensurePointerSocket();
    pws.send(`type:scroll\ndx:${Math.round(dx)}\ndy:${Math.round(dy)}\n\n`);
  }

  _rejectAllPending(err) {
    for (const [, waiter] of this.pending) {
      clearTimeout(waiter.timer);
      waiter.reject(err);
    }
    this.pending.clear();
  }

  close() {
    if (this.pointerWs) {
      this.pointerWs.close();
      this.pointerWs = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.registered = false;
  }
}

const sessions = new Map();

function getSession(device, onClientKey) {
  let session = sessions.get(device.id);
  if (
    !session ||
    session.device.ip !== device.ip ||
    session.device.port !== device.port
  ) {
    if (session) session.close();
    session = new WebOSSession({ ...device }, onClientKey);
    sessions.set(device.id, session);
  } else {
    session.device = { ...device };
    session.onClientKey = onClientKey;
  }
  return session;
}

export async function connectWebOS(device, onClientKey) {
  const session = getSession(device, onClientKey);
  return session.connect();
}

export async function sendWebOSKey(device, action, onClientKey) {
  const session = getSession(device, onClientKey);

  if (action === 'power') {
    await session.request('ssap://system/turnOff');
    session.close();
    return { ok: true, message: 'Sent Power Off to LG TV' };
  }
  if (action === 'vol_up') {
    await session.request('ssap://audio/volumeUp');
    return { ok: true, message: 'Volume Up' };
  }
  if (action === 'vol_down') {
    await session.request('ssap://audio/volumeDown');
    return { ok: true, message: 'Volume Down' };
  }
  if (action === 'ch_up') {
    await session.sendPointerButton('CHANNELUP');
    return { ok: true, message: 'Channel Up' };
  }
  if (action === 'ch_down') {
    await session.sendPointerButton('CHANNELDOWN');
    return { ok: true, message: 'Channel Down' };
  }
  if (action === 'mute') {
    session.muted = !session.muted;
    await session.request('ssap://audio/setMute', { mute: session.muted });
    return { ok: true, message: session.muted ? 'Muted' : 'Unmuted' };
  }
  if (action === 'play_pause') {
    const uri = session.playing ? 'ssap://media.controls/pause' : 'ssap://media.controls/play';
    session.playing = !session.playing;
    await session.request(uri);
    return { ok: true, message: session.playing ? 'Play' : 'Pause' };
  }
  if (action === 'play') {
    session.playing = true;
    await session.request('ssap://media.controls/play');
    return { ok: true, message: 'Play' };
  }
  if (action === 'pause') {
    session.playing = false;
    await session.request('ssap://media.controls/pause');
    return { ok: true, message: 'Pause' };
  }
  if (action === 'rewind') {
    await session.request('ssap://media.controls/rewind');
    return { ok: true, message: 'Rewind' };
  }
  if (action === 'fast_forward') {
    await session.request('ssap://media.controls/fastForward');
    return { ok: true, message: 'Fast Forward' };
  }
  if (action === 'input') {
    await session.sendPointerButton('INPUT');
    return { ok: true, message: 'Opened Input Picker' };
  }
  if (action === 'multiview') {
    let target = 'com.webos.app.multiview';
    try {
      const installed = await listWebOSApps(device, onClientKey);
      const match = installed.find((a) => /multiview|multi.?view|twinview/i.test(`${a.title} ${a.id}`));
      if (match) target = match.id;
    } catch {
      // use default multiview id
    }
    await session.request('ssap://system.launcher/launch', { id: target });
    return { ok: true, message: `Opened Multi View (${target})` };
  }
  if (/^HDMI_[1-4]$/i.test(action)) {
    const inputId = action.toUpperCase();
    await session.request('ssap://tv/switchInput', { inputId });
    return { ok: true, message: `Switched to ${inputId}` };
  }

  const btn = POINTER_BUTTONS[action];
  if (!btn) {
    throw new Error(`Unsupported LG webOS key action: ${action}`);
  }
  await session.sendPointerButton(btn);
  return { ok: true, message: `Sent ${btn}` };
}

export async function sendWebOSText(device, text, submit = false, onClientKey) {
  const session = getSession(device, onClientKey);
  if (text) {
    await session.request('ssap://com.webos.service.ime/insertText', {
      text: String(text),
      replace: 0
    });
  }
  if (submit) {
    await session.request('ssap://com.webos.service.ime/sendEnterKey');
  }
  return { ok: true, message: submit ? 'Sent text and Enter' : 'Sent text' };
}

export async function sendWebOSPointer(device, kind, dx, dy, onClientKey) {
  const session = getSession(device, onClientKey);
  if (kind === 'click') {
    await session.sendPointerClick();
    return { ok: true, message: 'Pointer click' };
  }
  if (kind === 'scroll') {
    await session.sendPointerScroll(dx || 0, dy || 0);
    return { ok: true, message: 'Pointer scroll' };
  }
  await session.sendPointerMove(dx || 0, dy || 0);
  return { ok: true, message: 'Pointer move' };
}

export async function listWebOSApps(device, onClientKey, forceRefresh = false) {
  const session = getSession(device, onClientKey);
  if (!forceRefresh && session.launchPointsCache) {
    return session.launchPointsCache;
  }
  const res = await session.request('ssap://com.webos.applicationManager/listLaunchPoints');
  const apps = (res?.launchPoints || []).map((lp) => ({
    id: lp.id,
    title: lp.title || lp.id
  }));
  session.launchPointsCache = apps;
  return apps;
}

export async function launchWebOSApp(device, appDef, overrideTarget, onClientKey) {
  const session = getSession(device, onClientKey);

  if (overrideTarget && /^HDMI_[1-4]$/i.test(overrideTarget)) {
    const inputId = overrideTarget.toUpperCase();
    await session.request('ssap://tv/switchInput', { inputId });
    return { ok: true, target: inputId, message: `Switched to ${inputId} for ${appDef.name}` };
  }

  let targetId = overrideTarget ? String(overrideTarget).trim() : '';

  if (!targetId) {
    let installed = [];
    try {
      installed = await listWebOSApps(device, onClientKey);
    } catch {
      installed = [];
    }

    if (installed.length > 0) {
      const idSet = new Set(installed.map((a) => a.id));
      targetId = appDef.webosIds.find((candidate) => idSet.has(candidate)) || '';
      if (!targetId) {
        const lowerKeywords = appDef.keywords.map((k) => k.toLowerCase());
        const matched = installed.find((a) => {
          const hay = `${a.title} ${a.id}`.toLowerCase();
          return lowerKeywords.some((kw) => hay.includes(kw));
        });
        if (matched) targetId = matched.id;
      }
    }

    if (!targetId) {
      targetId = appDef.webosIds[0];
    }
  }

  await session.request('ssap://system.launcher/launch', { id: targetId });
  return { ok: true, target: targetId, message: `Launched ${appDef.name} (${targetId})` };
}
