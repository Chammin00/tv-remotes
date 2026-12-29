import http from 'node:http';

const KEY_MAP = {
  power: 'Power',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  ok: 'Select',
  back: 'Back',
  home: 'Home',
  menu: 'Info',
  vol_up: 'VolumeUp',
  vol_down: 'VolumeDown',
  mute: 'VolumeMute',
  play_pause: 'Play',
  play: 'Play',
  pause: 'Play',
  rewind: 'Rev',
  fast_forward: 'Fwd',
  ch_up: 'ChannelUp',
  ch_down: 'ChannelDown',
  input: 'InputTuner',
  HDMI_1: 'InputHDMI1',
  HDMI_2: 'InputHDMI2',
  HDMI_3: 'InputHDMI3',
  HDMI_4: 'InputHDMI4',
  num_0: 'Lit_0',
  num_1: 'Lit_1',
  num_2: 'Lit_2',
  num_3: 'Lit_3',
  num_4: 'Lit_4',
  num_5: 'Lit_5',
  num_6: 'Lit_6',
  num_7: 'Lit_7',
  num_8: 'Lit_8',
  num_9: 'Lit_9'
};

const ROKU_DEFAULT_IDS = {
  netflix: '12',
  youtube: '837',
  plex: '13535',
  prime: '13',
  crunchyroll: '2595',
  directv: '140474',
  twitch: '50539',
  xbox: 'InputHDMI1',
  luna: '660973'
};

function rokuRequest(ip, port, method, reqPath, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: ip, port: port || 8060, method, path: reqPath, timeout: timeoutMs },
      (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode || 200, body }));
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Roku timed out at ${ip}:${port || 8060}`));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function connectRoku(device) {
  if (!device.ip) throw new Error('Enter the Roku IP address in Settings first.');
  const { body } = await rokuRequest(device.ip, device.port, 'GET', '/query/device-info');
  const nameMatch = body.match(/<user-device-name>([^<]+)<\/user-device-name>/i)
    || body.match(/<model-name>([^<]+)<\/model-name>/i);
  const label = nameMatch ? nameMatch[1] : device.name;
  return { connected: true, pairing: false, message: `Connected to Roku "${label}" (${device.ip}).` };
}

export async function sendRokuKey(device, action) {
  const key = KEY_MAP[action];
  if (!key) throw new Error(`Unsupported Roku action: ${action}`);
  await rokuRequest(device.ip, device.port, 'POST', `/keypress/${key}`);
  return { ok: true, message: `Roku: ${key}` };
}

export async function sendRokuText(device, text, submit = false) {
  for (const ch of String(text || '')) {
    await rokuRequest(device.ip, device.port, 'POST', `/keypress/Lit_${encodeURIComponent(ch)}`);
  }
  if (submit) {
    await rokuRequest(device.ip, device.port, 'POST', '/keypress/Enter');
  }
  return { ok: true, message: submit ? 'Sent text and Enter to Roku' : 'Sent text to Roku' };
}

export async function listRokuApps(device) {
  const { body } = await rokuRequest(device.ip, device.port, 'GET', '/query/apps');
  const apps = [];
  const regex = /<app\s+id="([^"]+)"[^>]*>([^<]+)<\/app>/gi;
  let m;
  while ((m = regex.exec(body)) !== null) {
    apps.push({ id: m[1], title: m[2].trim() });
  }
  return apps;
}

export async function launchRokuApp(device, appDef, overrideTarget) {
  const cleanOverride = String(overrideTarget || '').trim();
  if (/^HDMI_[1-4]$/i.test(cleanOverride)) {
    return sendRokuKey(device, cleanOverride.toUpperCase());
  }

  let channelId = cleanOverride;
  if (!channelId) {
    let installed = [];
    try {
      installed = await listRokuApps(device);
    } catch {
      installed = [];
    }
    if (installed.length > 0) {
      const kws = appDef.keywords.map((k) => k.toLowerCase());
      const match = installed.find((a) => {
        const hay = a.title.toLowerCase();
        return kws.some((kw) => hay.includes(kw));
      });
      if (match) channelId = match.id;
    }
    if (!channelId) {
      channelId = ROKU_DEFAULT_IDS[appDef.id] || '';
    }
  }

  if (/^InputHDMI[1-4]$/i.test(channelId)) {
    await rokuRequest(device.ip, device.port, 'POST', `/keypress/${channelId}`);
    return { ok: true, target: channelId, message: `Switched Roku to ${channelId}` };
  }

  if (!channelId) {
    throw new Error(`${appDef.name} not found on this Roku. Set a custom Channel ID or HDMI in Settings.`);
  }

  await rokuRequest(device.ip, device.port, 'POST', `/launch/${encodeURIComponent(channelId)}`);
  return { ok: true, target: channelId, message: `Launched ${appDef.name} on Roku (${channelId})` };
}
