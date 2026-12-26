import dgram from 'node:dgram';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function normalizeMac(mac) {
  const hex = String(mac || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 12) return '';
  return hex.match(/.{2}/g).join(':');
}

export async function lookupMacForIp(ip) {
  if (!ip) return '';
  try {
    const { stdout } = await execFileAsync('arp', ['-a', ip], { timeout: 2500 });
    const match = stdout.match(/([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}/);
    return match ? normalizeMac(match[0]) : '';
  } catch {
    return '';
  }
}

export function sendWakeOnLan(mac) {
  const clean = normalizeMac(mac);
  if (!clean) {
    return Promise.reject(
      new Error('No MAC address saved for this TV. Open Settings to add the TV MAC address (or connect once while TV is on).')
    );
  }

  const macBytes = Buffer.from(clean.replace(/:/g, ''), 'hex');
  const magic = Buffer.alloc(6 + 16 * 6);
  magic.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) {
    macBytes.copy(magic, 6 + i * 6);
  }

  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (err) => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      reject(err);
    });
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(magic, 0, magic.length, 9, '255.255.255.255', (err) => {
        try {
          socket.close();
        } catch {
          // ignore
        }
        if (err) reject(err);
        else resolve({ ok: true, mac: clean, message: `Sent Wake-on-LAN to ${clean}` });
      });
    });
  });
}
