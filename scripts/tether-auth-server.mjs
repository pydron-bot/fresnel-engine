// TETHER Phase 5 Authoritative Multi-Human WebSocket Server.
// Zero external dependencies (built-in node:http + RFC 6455 binary framing),
// so it runs cleanly on Node 20.x and Node 24.x without installing `ws`.
//
// Usage:
//   node scripts/tether-auth-server.mjs --port 8791 --team-size 16 --tick-rate 60 --snapshot-rate 20
//
// Health endpoint: GET /health -> JSON rooms/humans/bots/tickMs/bytesPerSec metrics.

import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { AuthServerManager } from '../examples/tethered/src/net/authServer.ts';
import { NET_PROTOCOL } from '../examples/tethered/src/net/protocol.ts';
import { MAPS } from '../examples/tethered/src/sim/map.ts';

const { values } = parseArgs({
  options: {
    port: { type: 'string' },
    host: { type: 'string' },
    origin: { type: 'string' },
    'team-size': { type: 'string' },
    'tick-rate': { type: 'string' },
    'snapshot-rate': { type: 'string' },
    'max-rooms': { type: 'string' },
    'trust-proxy': { type: 'boolean' },
  },
});

const port = Number(values.port ?? 8791);
const host = values.host ?? '127.0.0.1';
const teamSize = Math.max(2, Math.min(32, Number(values['team-size'] ?? 16)));
const tickRate = Number(values['tick-rate'] ?? (teamSize >= 24 ? 30 : 60));
const snapshotRate = Number(values['snapshot-rate'] ?? 20);
const maxRooms = Math.max(1, Number(values['max-rooms'] ?? 8));
const trustProxy = !!values['trust-proxy'];
const allowedOrigin = values.origin ? new URL(values.origin).origin : null;

const manager = new AuthServerManager(maxRooms, 60, trustProxy);

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function originOk(origin) {
  if (!origin) return !allowedOrigin;
  if (allowedOrigin) return origin === allowedOrigin;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
}

/** Encode a server -> client RFC 6455 binary frame (unmasked). */
function wsEncodeBinary(payload) {
  const len = payload.byteLength;
  let head;
  if (len < 126) {
    head = Buffer.allocUnsafe(2);
    head[0] = 0x82; // FIN + binary opcode
    head[1] = len;
  } else if (len < 65536) {
    head = Buffer.allocUnsafe(4);
    head[0] = 0x82;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.allocUnsafe(10);
    head[0] = 0x82;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength)]);
}

function wsDecodeFrames(state, chunk, onMessage, onClose) {
  state.buf = Buffer.concat([state.buf, chunk]);
  while (state.buf.length >= 2) {
    const b0 = state.buf[0];
    const b1 = state.buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let off = 2;
    if (len === 126) {
      if (state.buf.length < 4) return;
      len = state.buf.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (state.buf.length < 10) return;
      const big = state.buf.readBigUInt64BE(2);
      if (big > 65536n) return onClose();
      len = Number(big);
      off = 10;
    }
    if (len > 65536) return onClose();
    const maskLen = masked ? 4 : 0;
    if (state.buf.length < off + maskLen + len) return;
    const mask = masked ? state.buf.subarray(off, off + 4) : null;
    off += maskLen;
    const payload = Buffer.from(state.buf.subarray(off, off + len));
    state.buf = state.buf.subarray(off + len);
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    if (opcode === 0x8) return onClose();
    if (opcode === 0x9) continue; // ignore ping frames
    if (opcode === 0x1 || opcode === 0x2) onMessage(new Uint8Array(payload));
  }
}

const server = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': allowedOrigin ?? '*',
    });
    res.end(JSON.stringify({ protocol: NET_PROTOCOL, tickRate, snapshotRate, teamSize, ...manager.health() }));
    return;
  }
  res.writeHead(404).end();
});

server.on('upgrade', (req, socket) => {
  socket.on('error', () => socket.destroy());
  if (!originOk(req.headers.origin)) {
    return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  }
  const ip = manager.clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for']);
  if (!manager.allowIp(ip)) {
    return socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
  }
  const key = req.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') {
    return socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  }
  let url;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  }
  const roomId = (url.searchParams.get('room') ?? 'frontier-1').slice(0, 32);
  const map = url.searchParams.get('map') ?? 'basin';
  if (!Object.hasOwn(MAPS, map)) {
    return socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  }
  const room = manager.getOrCreateRoom(roomId, { map, teamSize, tickRate, snapshotRate });
  if (!room) {
    return socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
  }

  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );

  const connId = randomUUID();
  const name = (url.searchParams.get('name') ?? 'Pilot').slice(0, 20);
  const role = Number(url.searchParams.get('role') ?? 0);
  const loadout = Number(url.searchParams.get('loadout') ?? 0);
  const partyCode = url.searchParams.get('party') ?? undefined;
  const token = url.searchParams.get('token') ?? undefined;

  const send = (bytes) => {
    if (socket.destroyed || !socket.writable) return;
    socket.write(wsEncodeBinary(bytes));
  };

  room.join(connId, { name, role, loadout, partyCode, token }, send);
  const parserState = { buf: Buffer.alloc(0) };
  const close = () => {
    room.disconnect(connId);
    socket.destroy();
  };
  socket.on('data', (chunk) => wsDecodeFrames(parserState, chunk, (bytes) => room.handleMessage(connId, bytes), close));
  socket.on('close', close);
});

const tickMs = 1000 / tickRate;
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(tickMs * 4, acc + (now - last));
  last = now;
  while (acc >= tickMs) {
    manager.stepAll(1 / tickRate);
    acc -= tickMs;
  }
}, 5).unref();

server.listen(port, host, () => {
  const addr = server.address();
  console.log(`TETHER authoritative server ws://${host}:${addr.port} (${teamSize}v${teamSize}, ${tickRate}Hz sim / ${snapshotRate}Hz delta)`);
});
