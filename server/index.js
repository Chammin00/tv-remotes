import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { APPS, getAppById } from './apps.js';
import {
  loadDevices,
  getDevice,
  createDevice,
  bulkAddDevices,
  updateDevice,
  deleteDevice,
  loadProfile,
  saveProfile,
  exportBackup,
  importBackup
} from './store.js';
import {
  isAdbAvailable,
  connectAdb,
  sendAdbKey,
  sendAdbText,
  launchAdbApp,
  listAdbPackages
} from './drivers/adb.js';
import {
  connectWebOS,
  sendWebOSKey,
  sendWebOSText,
  sendWebOSPointer,
  launchWebOSApp,
  listWebOSApps
} from './drivers/webos.js';
import {
  connectRoku,
  sendRokuKey,
  sendRokuText,
  launchRokuApp,
  listRokuApps
} from './drivers/roku.js';
import {
  connectSamsung,
  sendSamsungKey,
  sendSamsungText,
  launchSamsungApp
} from './drivers/samsung.js';
import {
  connectBravia,
  wakeBravia,
  sendBraviaKey,
  sendBraviaText,
  launchBraviaApp,
  listBraviaApps
} from './drivers/bravia.js';
import { discoverDevices } from './discovery.js';
import { lookupMacForIp, sendWakeOnLan } from './wol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = Number(process.env.PORT) || 3780;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function getLanUrls(port) {
  const urls = [`http://localhost:${port}`];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 128 * 1024) {
        reject(new Error('Request payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, pathname) {
  const method = req.method;

  if (method === 'GET' && pathname === '/api/state') {
    const adbReady = await isAdbAvailable();
    return sendJson(res, 200, {
      devices: loadDevices(),
      apps: APPS,
      profile: loadProfile(),
      adbAvailable: adbReady,
      lanUrls: getLanUrls(PORT)
    });
  }

  if (method === 'PUT' && pathname === '/api/profile') {
    const body = await readJsonBody(req);
    const profile = saveProfile(body);
    return sendJson(res, 200, { profile });
  }

  if (method === 'PUT' && pathname === '/api/active') {
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/backup') {
    return sendJson(res, 200, exportBackup());
  }

  if (method === 'POST' && pathname === '/api/backup') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, importBackup(body));
  }

  if (method === 'POST' && pathname === '/api/discover') {
    const found = await discoverDevices();
    const enriched = await Promise.all(
      found.map(async (item) => ({
        ...item,
        mac: item.mac || (await lookupMacForIp(item.ip))
      }))
    );
    return sendJson(res, 200, { devices: enriched });
  }

  if (method === 'POST' && pathname === '/api/devices/bulk') {
    const body = await readJsonBody(req);
    const items = Array.isArray(body.devices) ? body.devices : [];
    const location = String(body.location || 'Home').trim() || 'Home';
    const enriched = await Promise.all(
      items.map(async (item) => ({
        ...item,
        location: item.location || location,
        mac: item.mac || (await lookupMacForIp(item.ip))
      }))
    );
    const result = bulkAddDevices(enriched, location);
    return sendJson(res, 201, result);
  }

  if (method === 'POST' && pathname === '/api/devices/all-off') {
    const devices = loadDevices();
    const live = devices.filter((d) => d.ip && !d.demoMode);
    if (live.length === 0) {
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        message: `[Demo] Sent Power Off to all ${devices.length} remotes.`
      });
    }
    const results = await Promise.allSettled(
      live.map((d) => {
        const cb = (k) => updateDevice(d.id, { clientKey: k });
        if (d.type === 'webos') return sendWebOSKey(d, 'power', cb);
        if (d.type === 'roku') return sendRokuKey(d, 'power');
        if (d.type === 'samsung') return sendSamsungKey(d, 'power', cb);
        if (d.type === 'bravia') return sendBraviaKey(d, 'power');
        return sendAdbKey(d, 'power');
      })
    );
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    return sendJson(res, 200, {
      ok: true,
      count: succeeded,
      message: `Powered off ${succeeded} of ${live.length} TV${live.length === 1 ? '' : 's'}.`
    });
  }

  if (method === 'POST' && pathname === '/api/devices') {
    const body = await readJsonBody(req);
    if (!body.mac && body.ip) {
      body.mac = await lookupMacForIp(body.ip);
    }
    const result = createDevice(body);
    return sendJson(res, result.duplicate ? 200 : 201, result);
  }

  const devMatch = pathname.match(/^\/api\/devices\/([^/]+)(?:\/([^/]+))?$/);
  if (!devMatch) {
    return sendJson(res, 404, { error: 'API route not found' });
  }

  const deviceId = decodeURIComponent(devMatch[1]);
  const subAction = devMatch[2] || '';

  if (method === 'PUT' && !subAction) {
    const body = await readJsonBody(req);
    const updated = updateDevice(deviceId, body);
    if (!updated) return sendJson(res, 404, { error: 'Device not found' });
    return sendJson(res, 200, { device: updated, devices: loadDevices() });
  }

  if (method === 'DELETE' && !subAction) {
    const removed = deleteDevice(deviceId);
    if (!removed) return sendJson(res, 404, { error: 'Device not found' });
    return sendJson(res, 200, { ok: true, devices: loadDevices() });
  }

  const device = getDevice(deviceId);
  if (!device) {
    return sendJson(res, 404, { error: 'Device not found' });
  }

  const saveClientKey = (key) => {
    updateDevice(device.id, { clientKey: key });
  };

  if (method === 'POST' && subAction === 'connect') {
    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        connected: true,
        demo: true,
        message: device.ip
          ? `Demo Mode active for ${device.name}. Disable Demo Mode in Settings to send live commands.`
          : `Demo Mode active. Open Remote Settings to enter ${device.name}'s IP address.`
      });
    }
    if (!device.mac && device.ip) {
      const mac = await lookupMacForIp(device.ip);
      if (mac) updateDevice(device.id, { mac });
    }
    const result =
      device.type === 'webos'
        ? await connectWebOS(device, saveClientKey)
        : device.type === 'roku'
          ? await connectRoku(device)
          : device.type === 'samsung'
            ? await connectSamsung(device, saveClientKey)
            : device.type === 'bravia'
              ? await connectBravia(device)
              : await connectAdb(device);
    return sendJson(res, 200, result);
  }

  if (method === 'POST' && subAction === 'wake') {
    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        message: `[Demo] Sent Wake-on-LAN to ${device.name}`
      });
    }
    if (device.type === 'adb') {
      const result = await sendAdbKey(device, 'power');
      return sendJson(res, 200, result);
    }
    if (device.type === 'bravia') {
      try {
        return sendJson(res, 200, await wakeBravia(device));
      } catch {
        // Fall back to Wake-on-LAN if TV HTTP is asleep
      }
    }
    let mac = device.mac;
    if (!mac) {
      mac = await lookupMacForIp(device.ip);
      if (mac) updateDevice(device.id, { mac });
    }
    const result = await sendWakeOnLan(mac);
    return sendJson(res, 200, result);
  }

  if (method === 'POST' && subAction === 'pointer') {
    const { kind, dx, dy } = await readJsonBody(req);
    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        message: kind === 'click' ? `[Demo] ${device.name}: Tap / Click` : `[Demo] ${device.name}: Pointer`
      });
    }
    if (device.type === 'webos') {
      const result = await sendWebOSPointer(device, kind, dx, dy, saveClientKey);
      return sendJson(res, 200, result);
    }
    if (kind === 'click') {
      return sendJson(res, 200, await sendAdbKey(device, 'ok'));
    }
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && subAction === 'key') {
    const { action } = await readJsonBody(req);
    if (!action) return sendJson(res, 400, { error: 'Missing key action' });

    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        message: `[Demo] ${device.name}: ${action.replace(/_/g, ' ').toUpperCase()}`
      });
    }

    const result =
      device.type === 'webos'
        ? await sendWebOSKey(device, action, saveClientKey)
        : device.type === 'roku'
          ? await sendRokuKey(device, action)
          : device.type === 'samsung'
            ? await sendSamsungKey(device, action, saveClientKey)
            : device.type === 'bravia'
              ? await sendBraviaKey(device, action)
              : await sendAdbKey(device, action);
    return sendJson(res, 200, result);
  }

  if (method === 'POST' && subAction === 'launch') {
    const { appId } = await readJsonBody(req);
    const appDef = getAppById(appId);
    if (!appDef) return sendJson(res, 400, { error: `Unknown app: ${appId}` });

    const override = device.appOverrides?.[appDef.id] || '';
    if (device.demoMode || !device.ip) {
      const targetLabel = override || (device.type === 'webos' ? appDef.webosIds[0] : appDef.adbPackages[0]);
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        target: targetLabel,
        message: `[Demo] Launching ${appDef.name} on ${device.name} (${targetLabel})`
      });
    }

    if (device.type === 'webos') {
      try {
        const result = await launchWebOSApp(device, appDef, override, saveClientKey);
        return sendJson(res, 200, result);
      } catch (firstErr) {
        let mac = device.mac;
        if (!mac && device.ip) {
          mac = await lookupMacForIp(device.ip);
          if (mac) updateDevice(device.id, { mac });
        }
        if (!mac) throw firstErr;

        await sendWakeOnLan(mac);
        for (let attempt = 0; attempt < 4; attempt++) {
          await new Promise((r) => setTimeout(r, 2200));
          try {
            const result = await launchWebOSApp(device, appDef, override, saveClientKey);
            return sendJson(res, 200, {
              ...result,
              woke: true,
              message: `Woke ${device.name} & launched ${appDef.name}`
            });
          } catch {
            // TV still waking up, retry
          }
        }
        throw new Error(`Sent Wake-on-LAN to ${device.name}, still waking up—tap ${appDef.name} again in a few seconds.`);
      }
    }

    if (device.type === 'roku') {
      return sendJson(res, 200, await launchRokuApp(device, appDef, override));
    }
    if (device.type === 'samsung') {
      return sendJson(res, 200, await launchSamsungApp(device, appDef, override, saveClientKey));
    }
    if (device.type === 'bravia') {
      return sendJson(res, 200, await launchBraviaApp(device, appDef, override));
    }

    const result = await launchAdbApp(device, appDef, override);
    return sendJson(res, 200, result);
  }

  if (method === 'POST' && subAction === 'text') {
    const { text, submit } = await readJsonBody(req);
    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        ok: true,
        demo: true,
        message: `[Demo] Sent "${text || ''}" to ${device.name}`
      });
    }

    const result =
      device.type === 'webos'
        ? await sendWebOSText(device, text, Boolean(submit), saveClientKey)
        : device.type === 'roku'
          ? await sendRokuText(device, text, Boolean(submit))
          : device.type === 'samsung'
            ? await sendSamsungText(device, text, Boolean(submit), saveClientKey)
            : device.type === 'bravia'
              ? await sendBraviaText(device, text, Boolean(submit))
              : await sendAdbText(device, text, Boolean(submit));
    return sendJson(res, 200, result);
  }

  if (method === 'GET' && subAction === 'apps') {
    if (device.demoMode || !device.ip) {
      return sendJson(res, 200, {
        demo: true,
        apps: APPS.map((a) => ({
          id: device.type === 'webos' ? a.webosIds[0] : a.adbPackages[0],
          title: a.name
        }))
      });
    }
    const apps =
      device.type === 'webos'
        ? await listWebOSApps(device, saveClientKey, true)
        : device.type === 'roku'
          ? await listRokuApps(device)
          : device.type === 'samsung'
            ? APPS.map((a) => ({ id: a.id, title: a.name }))
            : device.type === 'bravia'
              ? await listBraviaApps(device, true)
              : (await listAdbPackages(device, true)).map((pkg) => ({ id: pkg, title: pkg }));
    return sendJson(res, 200, { apps });
  }

  return sendJson(res, 404, { error: 'Unknown device endpoint' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
    } else {
      serveStatic(req, res, url.pathname);
    }
  } catch (err) {
    sendJson(res, 500, { error: err?.message || 'Internal server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('TV Remotes server running:');
  for (const u of getLanUrls(PORT)) {
    console.log(`  ${u}`);
  }
});
