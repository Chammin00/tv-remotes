import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import { listConnectedAdbDevices } from './drivers/adb.js';

function getLocalSubnets() {
  const subnets = new Set();
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        // Focus on standard home LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
        if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(iface.address)) {
          const parts = iface.address.split('.');
          subnets.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
        }
      }
    }
  }
  return Array.from(subnets);
}

function probePort(ip, port, timeoutMs = 320) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, ip);
  });
}

async function scanSubnetPorts() {
  const subnets = getLocalSubnets();
  const found = [];
  const targets = [];

  for (const prefix of subnets) {
    for (let i = 1; i <= 254; i++) {
      targets.push(`${prefix}.${i}`);
    }
  }

  // Probe in fast concurrent batches so a /24 scan finishes in ~2.5s
  const batchSize = 48;
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (ip) => {
        const [p3001, p3000, p5555, p8060, p8002] = await Promise.all([
          probePort(ip, 3001),
          probePort(ip, 3000),
          probePort(ip, 5555),
          probePort(ip, 8060),
          probePort(ip, 8002)
        ]);
        if (p3001 || p3000) {
          found.push({
            name: `LG webOS TV (${ip})`,
            ip,
            port: p3001 ? 3001 : 3000,
            type: 'webos',
            source: 'port-scan'
          });
        }
        if (p5555) {
          found.push({
            name: `Fire TV / Android TV (${ip})`,
            ip,
            port: 5555,
            type: 'adb',
            source: 'port-scan'
          });
        }
        if (p8060) {
          found.push({
            name: `Roku TV (${ip})`,
            ip,
            port: 8060,
            type: 'roku',
            source: 'port-scan'
          });
        }
        if (p8002) {
          found.push({
            name: `Samsung TV (${ip})`,
            ip,
            port: 8002,
            type: 'samsung',
            source: 'port-scan'
          });
        }
      })
    );
  }
  return found;
}

function scanSsdpWebOS(timeoutMs = 2200) {
  return new Promise((resolve) => {
    const found = new Map();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    const searchPayload = Buffer.from(
      [
        'M-SEARCH * HTTP/1.1',
        'HOST: 239.255.255.250:1900',
        'MAN: "ssdp:discover"',
        'MX: 2',
        'ST: urn:lge-com:service:webos-second-screen:1',
        '',
        ''
      ].join('\r\n')
    );

    const genericPayload = Buffer.from(
      [
        'M-SEARCH * HTTP/1.1',
        'HOST: 239.255.255.250:1900',
        'MAN: "ssdp:discover"',
        'MX: 2',
        'ST: ssdp:all',
        '',
        ''
      ].join('\r\n')
    );

    socket.on('message', (msg, rinfo) => {
      const text = msg.toString('utf8');
      const isLG = /webos|lge-com|LG Electronics|WebOS/i.test(text);
      const isAndroidTv = /Android|FireTV|AFT|DIAL|Google Cast/i.test(text);

      if (isLG && !found.has(`webos:${rinfo.address}`)) {
        found.set(`webos:${rinfo.address}`, {
          name: `LG webOS TV (${rinfo.address})`,
          ip: rinfo.address,
          port: 3001,
          type: 'webos',
          source: 'ssdp'
        });
      } else if (isAndroidTv && !found.has(`adb:${rinfo.address}`)) {
        found.set(`adb:${rinfo.address}`, {
          name: `Fire TV / Android TV (${rinfo.address})`,
          ip: rinfo.address,
          port: 5555,
          type: 'adb',
          source: 'ssdp'
        });
      }
    });

    socket.on('error', () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(Array.from(found.values()));
    });

    socket.bind(() => {
      try {
        socket.send(searchPayload, 0, searchPayload.length, 1900, '239.255.255.250');
        socket.send(genericPayload, 0, genericPayload.length, 1900, '239.255.255.250');
      } catch {
        // ignore multicast send errors on restricted adapters
      }
    });

    setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(Array.from(found.values()));
    }, timeoutMs);
  });
}

export async function discoverDevices() {
  const [ssdpDevices, portDevices, adbDevices] = await Promise.all([
    scanSsdpWebOS(),
    scanSubnetPorts(),
    listConnectedAdbDevices()
  ]);

  const merged = new Map();
  for (const dev of [...portDevices, ...ssdpDevices, ...adbDevices]) {
    const key = `${dev.type}:${dev.ip}`;
    if (!merged.has(key)) {
      merged.set(key, dev);
    }
  }
  return Array.from(merged.values());
}
