import { SimpleWebSocket } from './wsClient.js';

const APP_NAME_B64 = Buffer.from('TV Remotes').toString('base64');

const KEY_MAP = {
  power: 'KEY_POWER',
  up: 'KEY_UP',
  down: 'KEY_DOWN',
  left: 'KEY_LEFT',
  right: 'KEY_RIGHT',
  ok: 'KEY_ENTER',
  back: 'KEY_RETURN',
  home: 'KEY_HOME',
  menu: 'KEY_MENU',
  vol_up: 'KEY_VOLUP',
  vol_down: 'KEY_VOLDOWN',
  mute: 'KEY_MUTE',
  play_pause: 'KEY_PLAY',
  play: 'KEY_PLAY',
  pause: 'KEY_PAUSE',
  rewind: 'KEY_REWIND',
  fast_forward: 'KEY_FF',
  ch_up: 'KEY_CHUP',
  ch_down: 'KEY_CHDOWN',
  input: 'KEY_SOURCE',
  HDMI_1: 'KEY_HDMI1',
  HDMI_2: 'KEY_HDMI2',
  HDMI_3: 'KEY_HDMI3',
  HDMI_4: 'KEY_HDMI4',
  num_0: 'KEY_0',
  num_1: 'KEY_1',
  num_2: 'KEY_2',
  num_3: 'KEY_3',
  num_4: 'KEY_4',
  num_5: 'KEY_5',
  num_6: 'KEY_6',
  num_7: 'KEY_7',
  num_8: 'KEY_8',
  num_9: 'KEY_9'
};

const SAMSUNG_APP_IDS = {
  netflix: '11101200001',
  youtube: '111299001912',
  plex: '3201512006963',
  prime: '3201910019365',
  xbox: '3202203026841',
  crunchyroll: '3201909019175',
  twitch: '3202206027834',
  directv: '3201907018786',
  luna: '3202203026842'
};

const sessions = new Map();

class SamsungSession {
  constructor(device, onToken) {
    this.device = device;
    this.onToken = onToken;
    this.ws = null;
    this.connected = false;
  }

  async connect() {
    if (this.ws && this.ws.readyState === 1 && this.connected) {
      return { connected: true, pairing: false, message: `Connected to ${this.device.name}` };
    }
    if (!this.device.ip) {
      throw new Error('Enter the Samsung TV IP address in Settings first.');
    }

    const tokenParam = this.device.clientKey ? `&token=${encodeURIComponent(this.device.clientKey)}` : '';
    const urls = [
      `wss://${this.device.ip}:${this.device.port || 8002}/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}${tokenParam}`,
      `ws://${this.device.ip}:8001/api/v2/channels/samsung.remote.control?name=${APP_NAME_B64}`
    ];

    let lastErr = null;
    for (const url of urls) {
      try {
        return await this._connectUrl(url);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error(`Could not connect to Samsung TV at ${this.device.ip}`);
  }

  _connectUrl(url) {
    return new Promise((resolve, reject) => {
      this.close();
      const ws = new SimpleWebSocket(url, { rejectUnauthorized: false, timeoutMs: 5000 });
      this.ws = ws;
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({
            connected: false,
            pairing: true,
            message: 'Allow prompt sent to your Samsung TV. Select "Allow" on the TV screen.'
          });
        }
      }, 3500);

      ws.once('error', (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      ws.once('close', () => {
        this.connected = false;
      });

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
        if (msg.event === 'ms.channel.connect') {
          clearTimeout(timer);
          this.connected = true;
          const token = msg.data?.token;
          if (token && token !== this.device.clientKey) {
            this.device.clientKey = token;
            this.onToken?.(token);
          }
          if (!settled) {
            settled = true;
            resolve({ connected: true, pairing: false, message: `Connected to ${this.device.name}` });
          }
        }
      });
    });
  }

  async send(payload) {
    const res = await this.connect();
    if (res.pairing) throw new Error(res.message);
    this.ws.send(JSON.stringify(payload));
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }
}

function getSession(device, onToken) {
  let s = sessions.get(device.id);
  if (!s || s.device.ip !== device.ip || s.device.port !== device.port) {
    if (s) s.close();
    s = new SamsungSession({ ...device }, onToken);
    sessions.set(device.id, s);
  } else {
    s.device = { ...device };
    s.onToken = onToken;
  }
  return s;
}

export async function connectSamsung(device, onToken) {
  return getSession(device, onToken).connect();
}

export async function sendSamsungKey(device, action, onToken) {
  const key = KEY_MAP[action];
  if (!key) throw new Error(`Unsupported Samsung action: ${action}`);
  await getSession(device, onToken).send({
    method: 'ms.remote.control',
    params: {
      Cmd: 'Click',
      DataOfCmd: key,
      Option: 'false',
      TypeOfRemote: 'SendRemoteKey'
    }
  });
  return { ok: true, message: `Samsung: ${key}` };
}

export async function sendSamsungText(device, text, submit = false, onToken) {
  const b64 = Buffer.from(String(text || ''), 'utf8').toString('base64');
  const session = getSession(device, onToken);
  await session.send({
    method: 'ms.remote.control',
    params: {
      Cmd: b64,
      DataOfCmd: 'base64',
      TypeOfRemote: 'SendInputString'
    }
  });
  if (submit) {
    await sendSamsungKey(device, 'ok', onToken);
  }
  return { ok: true, message: submit ? 'Sent text and Enter' : 'Sent text' };
}

export async function launchSamsungApp(device, appDef, overrideTarget, onToken) {
  const cleanOverride = String(overrideTarget || '').trim();
  if (/^HDMI_[1-4]$/i.test(cleanOverride)) {
    return sendSamsungKey(device, cleanOverride.toUpperCase(), onToken);
  }
  const appId = cleanOverride || SAMSUNG_APP_IDS[appDef.id];
  if (!appId) {
    throw new Error(`No Samsung App ID mapped for ${appDef.name}. Set one in Settings.`);
  }
  await getSession(device, onToken).send({
    method: 'ms.channel.emit',
    params: {
      event: 'ed.apps.launch',
      to: 'host',
      data: { appId, action_type: 'DEEP_LINK' }
    }
  });
  return { ok: true, target: appId, message: `Launched ${appDef.name} on Samsung (${appId})` };
}
