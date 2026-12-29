import http from 'node:http';

const IRCC_CODES = {
  power: 'AAAAAQAAAAEAAAAVAw==',
  up: 'AAAAAQAAAAEAAAB0Aw==',
  down: 'AAAAAQAAAAEAAAB1Aw==',
  left: 'AAAAAQAAAAEAAAA0Aw==',
  right: 'AAAAAQAAAAEAAAAzAw==',
  ok: 'AAAAAQAAAAEAAABlAw==',
  back: 'AAAAAgAAAJcAAAAjAw==',
  home: 'AAAAAQAAAAEAAABgAw==',
  menu: 'AAAAAgAAAJcAAAA2Aw==',
  vol_up: 'AAAAAQAAAAEAAAASAw==',
  vol_down: 'AAAAAQAAAAEAAAATAw==',
  mute: 'AAAAAQAAAAEAAAAUAw==',
  play_pause: 'AAAAAgAAAJcAAAAaAw==',
  play: 'AAAAAgAAAJcAAAAaAw==',
  pause: 'AAAAAgAAAJcAAAAZAw==',
  rewind: 'AAAAAgAAAJcAAAAbAw==',
  fast_forward: 'AAAAAgAAAJcAAAAcAw==',
  ch_up: 'AAAAAQAAAAEAAAAQAw==',
  ch_down: 'AAAAAQAAAAEAAAARAw==',
  input: 'AAAAAQAAAAEAAAAlAw==',
  HDMI_1: 'AAAAAgAAABoAAABaAw==',
  HDMI_2: 'AAAAAgAAABoAAABbAw==',
  HDMI_3: 'AAAAAgAAABoAAABcAw==',
  HDMI_4: 'AAAAAgAAABoAAABdAw==',
  num_0: 'AAAAAQAAAAEAAAAJAw==',
  num_1: 'AAAAAQAAAAEAAAAAAw==',
  num_2: 'AAAAAQAAAAEAAAABAw==',
  num_3: 'AAAAAQAAAAEAAAACAw==',
  num_4: 'AAAAAQAAAAEAAAADAw==',
  num_5: 'AAAAAQAAAAEAAAAEAw==',
  num_6: 'AAAAAQAAAAEAAAAFAw==',
  num_7: 'AAAAAQAAAAEAAAAGAw==',
  num_8: 'AAAAAQAAAAEAAAAHAw==',
  num_9: 'AAAAAQAAAAEAAAAIAw=='
};

const appListCache = new Map();

function braviaPost(device, reqPath, body, extraHeaders = {}, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (!device.ip) return reject(new Error('Enter the Sony Bravia IP address in Settings first.'));
    const psk = String(device.clientKey || '0000').trim() || '0000';
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const headers = {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Auth-PSK': psk,
      'Content-Length': Buffer.byteLength(data),
      ...extraHeaders
    };
    const req = http.request(
      { host: device.ip, port: device.port || 80, method: 'POST', path: reqPath, headers, timeout: timeoutMs },
      (res) => {
        let out = '';
        res.on('data', (c) => { out += c; });
        res.on('end', () => {
          if (res.statusCode === 403 || res.statusCode === 401) {
            return reject(
              new Error(
                'Sony Bravia rejected the Pre-Shared Key (403). On TV: Settings > Network > Home network > IP control > Authentication = Normal and Pre-Shared Key, then enter the same PSK in Remote Settings.'
              )
            );
          }
          if ((res.statusCode || 500) >= 400) {
            return reject(new Error(`Sony Bravia HTTP ${res.statusCode}`));
          }
          resolve(out);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Sony Bravia timed out at ${device.ip}`)));
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

export async function connectBravia(device) {
  const raw = await braviaPost(device, '/sony/system', {
    method: 'getSystemInformation',
    id: 1,
    params: [],
    version: '1.0'
  });
  let model = device.name;
  try {
    const parsed = JSON.parse(raw);
    model = parsed?.result?.[0]?.model || model;
  } catch {
    // ignore
  }
  return {
    connected: true,
    pairing: false,
    message: `Connected to Sony Bravia ${model} (${device.ip}).`
  };
}

export async function wakeBravia(device) {
  await braviaPost(device, '/sony/system', {
    method: 'setPowerStatus',
    id: 1,
    params: [{ status: true }],
    version: '1.0'
  });
  return { ok: true, message: `Powered on ${device.name}` };
}

export async function sendBraviaKey(device, action) {
  const code = IRCC_CODES[action];
  if (!code) throw new Error(`Unsupported Sony Bravia action: ${action}`);
  const soap =
    `<?xml version="1.0"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>${code}</IRCCCode></u:X_SendIRCC></s:Body>` +
    `</s:Envelope>`;

  await braviaPost(device, '/sony/IRCC', soap, {
    'Content-Type': 'text/xml; charset=UTF-8',
    SOAPACTION: '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"'
  });
  return { ok: true, message: `Bravia: ${action.replace(/_/g, ' ').toUpperCase()}` };
}

export async function sendBraviaText(device, text, submit = false) {
  await braviaPost(device, '/sony/appControl', {
    method: 'setTextForm',
    id: 1,
    params: [String(text || '')],
    version: '1.0'
  });
  if (submit) {
    await sendBraviaKey(device, 'ok');
  }
  return { ok: true, message: submit ? 'Sent text and Enter to Bravia' : 'Sent text to Bravia' };
}

export async function listBraviaApps(device, forceRefresh = false) {
  if (!forceRefresh && appListCache.has(device.ip)) {
    return appListCache.get(device.ip);
  }
  const raw = await braviaPost(device, '/sony/appControl', {
    method: 'getApplicationList',
    id: 1,
    params: [],
    version: '1.0'
  });
  const parsed = JSON.parse(raw);
  const items = parsed?.result?.[0] || [];
  const apps = items.map((a) => ({ id: a.uri, title: a.title || a.uri }));
  appListCache.set(device.ip, apps);
  return apps;
}

export async function launchBraviaApp(device, appDef, overrideTarget) {
  const cleanOverride = String(overrideTarget || '').trim();
  if (/^HDMI_[1-4]$/i.test(cleanOverride)) {
    return sendBraviaKey(device, cleanOverride.toUpperCase());
  }

  let uri = cleanOverride;
  if (!uri) {
    const installed = await listBraviaApps(device);
    const exactTitle = appDef.name.toLowerCase();
    const pkgs = (appDef.adbPackages || []).map((p) => p.toLowerCase());
    const kws = appDef.keywords.map((k) => k.toLowerCase());

    const match =
      installed.find((a) => a.title.trim().toLowerCase() === exactTitle) ||
      installed.find((a) => pkgs.some((p) => a.id.toLowerCase().includes(p))) ||
      installed.find((a) => {
        const hay = `${a.title} ${a.id}`.toLowerCase();
        return kws.some((kw) => hay.includes(kw));
      });
    if (match) uri = match.id;
  }

  if (!uri) {
    throw new Error(`${appDef.name} was not found on this Sony Bravia. Open Settings to set a custom App URI or HDMI input.`);
  }

  await braviaPost(device, '/sony/appControl', {
    method: 'setActiveApp',
    id: 1,
    params: [{ uri }],
    version: '1.0'
  });
  return { ok: true, target: uri, message: `Launched ${appDef.name} on Sony Bravia` };
}
