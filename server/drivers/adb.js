import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const KEY_MAP = {
  power: 'KEYCODE_POWER',
  up: 'KEYCODE_DPAD_UP',
  down: 'KEYCODE_DPAD_DOWN',
  left: 'KEYCODE_DPAD_LEFT',
  right: 'KEYCODE_DPAD_RIGHT',
  ok: 'KEYCODE_DPAD_CENTER',
  back: 'KEYCODE_BACK',
  home: 'KEYCODE_HOME',
  menu: 'KEYCODE_MENU',
  vol_up: 'KEYCODE_VOLUME_UP',
  vol_down: 'KEYCODE_VOLUME_DOWN',
  mute: 'KEYCODE_VOLUME_MUTE',
  ch_up: 'KEYCODE_CHANNEL_UP',
  ch_down: 'KEYCODE_CHANNEL_DOWN',
  play_pause: 'KEYCODE_MEDIA_PLAY_PAUSE',
  play: 'KEYCODE_MEDIA_PLAY',
  pause: 'KEYCODE_MEDIA_PAUSE',
  rewind: 'KEYCODE_MEDIA_REWIND',
  fast_forward: 'KEYCODE_MEDIA_FAST_FORWARD',
  input: 'KEYCODE_TV_INPUT',
  HDMI_1: 'KEYCODE_TV_INPUT_HDMI_1',
  HDMI_2: 'KEYCODE_TV_INPUT_HDMI_2',
  HDMI_3: 'KEYCODE_TV_INPUT_HDMI_3',
  HDMI_4: 'KEYCODE_TV_INPUT_HDMI_4',
  num_0: 'KEYCODE_0',
  num_1: 'KEYCODE_1',
  num_2: 'KEYCODE_2',
  num_3: 'KEYCODE_3',
  num_4: 'KEYCODE_4',
  num_5: 'KEYCODE_5',
  num_6: 'KEYCODE_6',
  num_7: 'KEYCODE_7',
  num_8: 'KEYCODE_8',
  num_9: 'KEYCODE_9'
};

const installedPackageCache = new Map();

function getSerial(device) {
  return `${device.ip}:${device.port || 5555}`;
}

async function runAdb(args, timeout = 7000) {
  try {
    const { stdout, stderr } = await execFileAsync('adb', args, { timeout });
    return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error('ADB executable not found on PATH. Install Android Platform Tools.');
    }
    const detail = (err.stderr || err.stdout || err.message || '').trim();
    throw new Error(detail || 'ADB command failed');
  }
}

export async function isAdbAvailable() {
  try {
    await runAdb(['version'], 3000);
    return true;
  } catch {
    return false;
  }
}

export async function connectAdb(device) {
  if (!device.ip) {
    throw new Error('Enter the Fire TV / Android TV IP address in Remote Settings first.');
  }
  const serial = getSerial(device);
  const { stdout, stderr } = await runAdb(['connect', serial], 6000);
  const combined = `${stdout} ${stderr}`.trim();

  if (/cannot connect|unable to connect|failed|refused|timed out/i.test(combined)) {
    throw new Error(`ADB could not reach ${serial}. Enable ADB Debugging on the TV. (${combined})`);
  }

  // Check if the TV is waiting for the user to click Allow on screen
  const { stdout: devList } = await runAdb(['devices'], 4000);
  const line = devList.split(/\r?\n/).find((l) => l.startsWith(serial));
  if (line && line.includes('unauthorized')) {
    return {
      connected: false,
      pairing: true,
      message: `Check your TV screen and select "Always allow" for ADB debugging (${serial}).`
    };
  }

  return {
    connected: true,
    pairing: false,
    message: `Connected to ${serial} via ADB.`
  };
}

async function ensureConnected(device) {
  const serial = getSerial(device);
  const { stdout } = await runAdb(['devices'], 4000);
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith(serial));
  if (line && /\bdevice\b/.test(line)) {
    return serial;
  }
  const res = await connectAdb(device);
  if (res.pairing) {
    throw new Error(res.message);
  }
  return serial;
}

export async function sendAdbKey(device, action) {
  const keycode = KEY_MAP[action];
  if (!keycode) {
    throw new Error(`Unsupported ADB key action: ${action}`);
  }
  const serial = await ensureConnected(device);
  await runAdb(['-s', serial, 'shell', 'input', 'keyevent', keycode], 5000);
  return { ok: true, message: `Sent ${keycode}` };
}

export async function sendAdbText(device, text, submit = false) {
  const serial = await ensureConnected(device);
  // ADB input text requires spaces encoded as %s and shell metacharacters escaped
  const escaped = String(text || '')
    .replace(/([\\"'`$&|;<>()!])/g, '\\$1')
    .replace(/ /g, '%s');
  if (escaped.length > 0) {
    await runAdb(['-s', serial, 'shell', 'input', 'text', escaped], 6000);
  }
  if (submit) {
    await runAdb(['-s', serial, 'shell', 'input', 'keyevent', 'KEYCODE_ENTER'], 5000);
  }
  return { ok: true, message: submit ? 'Sent text and Enter' : 'Sent text' };
}

export async function listAdbPackages(device, forceRefresh = false) {
  const serial = await ensureConnected(device);
  if (!forceRefresh && installedPackageCache.has(serial)) {
    return installedPackageCache.get(serial);
  }
  const { stdout } = await runAdb(['-s', serial, 'shell', 'pm', 'list', 'packages'], 8000);
  const packages = stdout
    .split(/\r?\n/)
    .map((line) => line.replace(/^package:/, '').trim())
    .filter(Boolean);
  installedPackageCache.set(serial, packages);
  return packages;
}

export async function launchAdbApp(device, appDef, overrideTarget) {
  const serial = await ensureConnected(device);

  if (overrideTarget && /^HDMI_[1-4]$/i.test(overrideTarget)) {
    return sendAdbKey(device, overrideTarget.toUpperCase());
  }

  let targetPackage = overrideTarget ? String(overrideTarget).trim() : '';

  if (!targetPackage) {
    let installed = [];
    try {
      installed = await listAdbPackages(device);
    } catch {
      installed = [];
    }

    if (installed.length > 0) {
      targetPackage = appDef.adbPackages.find((pkg) => installed.includes(pkg)) || '';
      if (!targetPackage) {
        const lowerKeywords = appDef.keywords.map((k) => k.toLowerCase());
        targetPackage =
          installed.find((pkg) => {
            const lp = pkg.toLowerCase();
            return lowerKeywords.some((kw) => lp.includes(kw));
          }) || '';
      }
    }

    if (!targetPackage) {
      targetPackage = appDef.adbPackages[0];
    }
  }

  // Try leanback launcher intent first, then standard monkey launcher
  try {
    const { stdout } = await runAdb(
      ['-s', serial, 'shell', 'monkey', '-p', targetPackage, '-c', 'android.intent.category.LEANBACK_LAUNCHER', '1'],
      6000
    );
    if (!/No activities found/i.test(stdout)) {
      return { ok: true, target: targetPackage, message: `Launched ${appDef.name} (${targetPackage})` };
    }
  } catch {
    // Fall through to standard launcher intent
  }

  const { stdout } = await runAdb(
    ['-s', serial, 'shell', 'monkey', '-p', targetPackage, '-c', 'android.intent.category.LAUNCHER', '1'],
    6000
  );
  if (/No activities found/i.test(stdout)) {
    throw new Error(
      `${appDef.name} (${targetPackage}) was not found on this TV. Open Remote Settings to set a custom package or HDMI input.`
    );
  }
  return { ok: true, target: targetPackage, message: `Launched ${appDef.name} (${targetPackage})` };
}

export async function listConnectedAdbDevices() {
  try {
    const { stdout } = await runAdb(['devices'], 3000);
    const results = [];
    for (const line of stdout.split(/\r?\n/).slice(1)) {
      const match = line.trim().match(/^(\d+\.\d+\.\d+\.\d+):(\d+)\s+(\S+)/);
      if (match) {
        results.push({
          name: `ADB TV (${match[1]})`,
          ip: match[1],
          port: Number(match[2]),
          type: 'adb',
          source: `adb:${match[3]}`
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}
