import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'devices.json');
const PROFILE_FILE = path.join(DATA_DIR, 'profile.json');

const DEFAULT_DEVICES = [
  {
    id: 'lg-living-room',
    name: 'LG webOS TV',
    type: 'webos',
    location: 'Home',
    ip: '',
    port: 3001,
    mac: '',
    clientKey: '',
    demoMode: true,
    appOverrides: {}
  },
  {
    id: 'fire-android-tv',
    name: 'Fire TV / Android TV',
    type: 'adb',
    location: 'Home',
    ip: '',
    port: 5555,
    mac: '',
    clientKey: '',
    demoMode: true,
    appOverrides: {}
  }
];

function normType(type) {
  return ['webos', 'adb', 'roku', 'samsung', 'bravia'].includes(type) ? type : 'adb';
}

function defaultPortFor(type) {
  if (type === 'webos') return 3001;
  if (type === 'roku') return 8060;
  if (type === 'samsung') return 8002;
  if (type === 'bravia') return 80;
  return 5555;
}

function normMac(mac) {
  const hex = String(mac || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  return hex.length === 12 ? hex.match(/.{2}/g).join(':') : '';
}

function normLoc(loc) {
  return String(loc || '').trim() || 'Home';
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadProfile() {
  ensureDataDir();
  if (!fs.existsSync(PROFILE_FILE)) {
    return { email: '', chips: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8'));
    const email = String(parsed.email || '').trim();
    let chips = Array.isArray(parsed.chips) ? parsed.chips : [];
    if (chips.length === 0 && email) {
      chips = [{ id: 'chip-email', label: 'Email', value: email }];
    }
    return { email, chips };
  } catch {
    return { email: '', chips: [] };
  }
}

export function saveProfile(patch) {
  ensureDataDir();
  const current = loadProfile();
  let chips = current.chips;
  if (Array.isArray(patch.chips)) {
    chips = patch.chips
      .map((c, idx) => ({
        id: String(c.id || `chip-${idx}-${Date.now()}`),
        label: String(c.label || 'Snippet').trim(),
        value: String(c.value || '').trim()
      }))
      .filter((c) => c.value.length > 0);
  }
  const email =
    patch.email !== undefined
      ? String(patch.email || '').trim()
      : chips[0]?.value || current.email;
  const next = { email, chips };
  const tempFile = `${PROFILE_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tempFile, PROFILE_FILE);
  return next;
}

export function loadDevices() {
  ensureDataDir();
  if (!fs.existsSync(DATA_FILE)) {
    saveDevices(DEFAULT_DEVICES);
    return structuredClone(DEFAULT_DEVICES);
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fall back to starter devices if file is corrupted
  }
  saveDevices(DEFAULT_DEVICES);
  return structuredClone(DEFAULT_DEVICES);
}

export function saveDevices(devices) {
  ensureDataDir();
  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(devices, null, 2), 'utf8');
  fs.renameSync(tempFile, DATA_FILE);
}

export function getDevice(id) {
  return loadDevices().find((d) => d.id === id) || null;
}

export function createDevice(input) {
  const devices = loadDevices();
  const type = normType(input.type);
  const ip = String(input.ip || '').trim();
  const mac = normMac(input.mac);
  const location = normLoc(input.location);
  const port = Number(input.port) || defaultPortFor(type);

  if (mac) {
    const byMac = devices.find((d) => normMac(d.mac) === mac);
    if (byMac) {
      let updatedIp = false;
      if (ip && byMac.ip !== ip) {
        byMac.ip = ip;
        byMac.port = port;
        byMac.demoMode = false;
        updatedIp = true;
        saveDevices(devices);
      }
      return { device: byMac, devices, duplicate: true, updatedIp };
    }
  }

  if (ip) {
    const byIp = devices.find(
      (d) =>
        d.type === type &&
        d.ip === ip &&
        normLoc(d.location).toLowerCase() === location.toLowerCase()
    );
    if (byIp) {
      return { device: byIp, devices, duplicate: true, updatedIp: false };
    }
  }

  const device = {
    id: `tv-${crypto.randomBytes(4).toString('hex')}`,
    name: String(input.name || (type === 'webos' ? 'LG webOS TV' : 'Fire TV')).trim(),
    type,
    location,
    ip,
    port,
    mac,
    clientKey: String(input.clientKey || '').trim(),
    demoMode: input.demoMode !== undefined ? Boolean(input.demoMode) : !ip,
    appOverrides: input.appOverrides && typeof input.appOverrides === 'object' ? input.appOverrides : {}
  };
  devices.push(device);
  saveDevices(devices);
  return { device, devices, duplicate: false, updatedIp: false };
}

export function bulkAddDevices(items, defaultLocation = 'Home') {
  const devices = loadDevices();
  const hasRealIncoming = items.some((i) => i && i.ip);
  const next = hasRealIncoming
    ? devices.filter((d) => d.ip && !d.demoMode)
    : [...devices];

  const added = [];
  const updated = [];
  let skipped = 0;

  for (const item of items) {
    const type = normType(item.type);
    const ip = String(item.ip || '').trim();
    if (!ip) continue;
    const mac = normMac(item.mac);
    const location = normLoc(item.location || defaultLocation);
    const port = Number(item.port) || defaultPortFor(type);

    if (mac) {
      const byMac = next.find((d) => normMac(d.mac) === mac);
      if (byMac) {
        if (byMac.ip !== ip) {
          byMac.ip = ip;
          byMac.port = port;
          byMac.demoMode = false;
          updated.push(byMac);
        } else {
          skipped++;
        }
        continue;
      }
    }

    const byIp = next.find(
      (d) =>
        d.type === type &&
        d.ip === ip &&
        normLoc(d.location).toLowerCase() === location.toLowerCase()
    );
    if (byIp) {
      if (mac && !byIp.mac) byIp.mac = mac;
      skipped++;
      continue;
    }

    const device = {
      id: `tv-${crypto.randomBytes(4).toString('hex')}`,
      name: String(item.name || (type === 'webos' ? `LG TV (${ip})` : `Fire TV (${ip})`)).trim(),
      type,
      location,
      ip,
      port,
      mac,
      clientKey: '',
      demoMode: false,
      appOverrides: {}
    };
    next.push(device);
    added.push(device);
  }

  if (next.length === 0) {
    return { added: [], updated: [], skipped, devices };
  }
  saveDevices(next);
  return { added, updated, skipped, devices: next };
}

export function updateDevice(id, patch) {
  const devices = loadDevices();
  const idx = devices.findIndex((d) => d.id === id);
  if (idx === -1) return null;

  const current = devices[idx];
  const nextIp = patch.ip !== undefined ? String(patch.ip).trim() : current.ip;
  const nextType = patch.type ? normType(patch.type) : current.type;
  const defaultPort = defaultPortFor(nextType);

  let nextDemoMode = current.demoMode;
  if (patch.demoMode !== undefined) {
    nextDemoMode = Boolean(patch.demoMode);
  } else if (nextIp && !current.ip) {
    nextDemoMode = false;
  }

  const updated = {
    ...current,
    name: patch.name !== undefined ? String(patch.name).trim() || current.name : current.name,
    type: nextType,
    location: patch.location !== undefined ? normLoc(patch.location) : normLoc(current.location),
    ip: nextIp,
    port: patch.port !== undefined ? Number(patch.port) || defaultPort : current.port,
    mac: patch.mac !== undefined ? normMac(patch.mac) : normMac(current.mac),
    clientKey: patch.clientKey !== undefined ? String(patch.clientKey).trim() : current.clientKey,
    demoMode: nextDemoMode,
    appOverrides:
      patch.appOverrides && typeof patch.appOverrides === 'object'
        ? patch.appOverrides
        : current.appOverrides
  };

  devices[idx] = updated;
  saveDevices(devices);
  return updated;
}

export function deleteDevice(id) {
  const devices = loadDevices();
  const filtered = devices.filter((d) => d.id !== id);
  if (filtered.length === devices.length) return false;
  saveDevices(filtered);
  return true;
}

export function exportBackup() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    devices: loadDevices(),
    profile: loadProfile()
  };
}

export function importBackup(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid backup JSON');
  }
  if (Array.isArray(data.devices) && data.devices.length > 0) {
    saveDevices(data.devices);
  }
  if (data.profile && typeof data.profile === 'object') {
    saveProfile(data.profile);
  }
  return {
    devices: loadDevices(),
    profile: loadProfile()
  };
}
