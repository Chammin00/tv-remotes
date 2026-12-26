import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

// Minimal RFC 6455 WebSocket client built on Node stdlib so LG webOS
// self-signed WSS (port 3001) and WS (port 3000) work with zero npm deps.
export class SimpleWebSocket extends EventEmitter {
  constructor(url, options = {}) {
    super();
    this.url = new URL(url);
    this.options = options;
    this.readyState = 0; // 0=CONNECTING, 1=OPEN, 2=CLOSING, 3=CLOSED
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.upgraded = false;
    this.fragmentChunks = [];
    this.fragmentOpcode = 0;
    this._connect();
  }

  _connect() {
    const isSecure = this.url.protocol === 'wss:';
    const port = Number(this.url.port) || (isSecure ? 443 : 80);
    const host = this.url.hostname;
    const timeoutMs = this.options.timeoutMs || 5000;

    const connectOpts = { host, port };
    if (isSecure) {
      connectOpts.rejectUnauthorized = this.options.rejectUnauthorized ?? false;
    }

    const socket = isSecure ? tls.connect(connectOpts) : net.connect(connectOpts);
    this.socket = socket;

    const timer = setTimeout(() => {
      if (this.readyState === 0) {
        socket.destroy(new Error(`WebSocket connection timeout to ${this.url.host}`));
      }
    }, timeoutMs);

    const onConnected = () => {
      const key = crypto.randomBytes(16).toString('base64');
      const reqPath = `${this.url.pathname || '/'}${this.url.search || ''}`;
      const headers = [
        `GET ${reqPath} HTTP/1.1`,
        `Host: ${this.url.host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        '\r\n'
      ].join('\r\n');
      socket.write(headers);
    };

    socket.once(isSecure ? 'secureConnect' : 'connect', onConnected);

    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      if (!this.upgraded) {
        const headerEnd = this.buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = this.buffer.subarray(0, headerEnd).toString('utf8');
        this.buffer = this.buffer.subarray(headerEnd + 4);
        clearTimeout(timer);

        if (!headerText.startsWith('HTTP/1.1 101')) {
          const firstLine = headerText.split('\r\n')[0];
          socket.destroy(new Error(`WebSocket handshake rejected: ${firstLine}`));
          return;
        }
        this.upgraded = true;
        this.readyState = 1;
        this.emit('open');
      }
      this._drainFrames();
    });

    socket.on('error', (err) => {
      clearTimeout(timer);
      this.readyState = 3;
      this.emit('error', err);
    });

    socket.on('close', () => {
      clearTimeout(timer);
      if (this.readyState !== 3) {
        this.readyState = 3;
        this.emit('close');
      }
    });
  }

  _drainFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      let payload = this.buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      this.buffer = this.buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x08) {
        this.close();
        return;
      }
      if (opcode === 0x09) {
        this._sendFrame(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) {
        continue;
      }

      if (opcode !== 0x00) {
        this.fragmentOpcode = opcode;
        this.fragmentChunks = [payload];
      } else {
        this.fragmentChunks.push(payload);
      }

      if (fin) {
        const full = Buffer.concat(this.fragmentChunks);
        this.fragmentChunks = [];
        if (this.fragmentOpcode === 0x01) {
          this.emit('message', full.toString('utf8'));
        } else if (this.fragmentOpcode === 0x02) {
          this.emit('message', full);
        }
      }
    }
  }

  _sendFrame(opcode, dataBuf) {
    if (this.readyState !== 1 || !this.socket || this.socket.destroyed) return;
    const payload = Buffer.isBuffer(dataBuf) ? dataBuf : Buffer.from(String(dataBuf), 'utf8');
    const len = payload.length;
    let headerLen = 2;
    if (len >= 126 && len < 65536) headerLen = 4;
    else if (len >= 65536) headerLen = 10;

    const maskKey = crypto.randomBytes(4);
    const frame = Buffer.allocUnsafe(headerLen + 4 + len);
    frame[0] = 0x80 | opcode;

    if (len < 126) {
      frame[1] = 0x80 | len;
    } else if (len < 65536) {
      frame[1] = 0x80 | 126;
      frame.writeUInt16BE(len, 2);
    } else {
      frame[1] = 0x80 | 127;
      frame.writeBigUInt64BE(BigInt(len), 2);
    }

    maskKey.copy(frame, headerLen);
    for (let i = 0; i < len; i++) {
      frame[headerLen + 4 + i] = payload[i] ^ maskKey[i & 3];
    }

    this.socket.write(frame);
  }

  send(text) {
    this._sendFrame(0x01, Buffer.from(String(text), 'utf8'));
  }

  close() {
    if (this.readyState === 3) return;
    if (this.readyState === 1) {
      this._sendFrame(0x08, Buffer.alloc(0));
    }
    this.readyState = 3;
    if (this.socket && !this.socket.destroyed) {
      this.socket.end();
      this.socket.destroy();
    }
    this.emit('close');
  }
}
