// TETHER's shared server: one big match (up to 32 a side) that everyone who joins plays in. Still in testing: the
// client doesn't show everything yet (docs/roadmap/tether.md), so the published game keeps its panel hidden (?server=1).
//
// Needs a Node that runs TypeScript files as they are: 22.18 or newer, or 24. And `npm ci`, for `ws`.
//
//   npm run tether:server -- --port 8791 --team-size 16 --tick-rate 60 --snapshot-rate 20
//
//   --origin https://game.example   the only page that may connect (default: pages on this computer)
//   --host 0.0.0.0                  listen beyond this computer (needs --origin)
//   --trust-proxy                   behind your own reverse proxy: read the caller's address from X-Forwarded-For
//
// GET /health answers with JSON: rooms, humans, bots, tick times and bytes per second.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { WebSocketServer, WebSocket } from 'ws';
import { AuthServerManager } from '../examples/tethered/src/net/authServer.ts';
import { encodeControl, NET_PROTOCOL } from '../examples/tethered/src/net/protocol.ts';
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

function whole(name, fallback, lo, hi) {
  const n = Number(values[name] ?? fallback);
  if (!Number.isInteger(n) || n < lo || n > hi) throw Error(`--${name} takes a whole number from ${lo} to ${hi}`);
  return n;
}
const port = whole('port', 8791, 0, 65535);
const teamSize = whole('team-size', 16, 2, 32);
const tickRate = whole('tick-rate', teamSize >= 24 ? 30 : 60, 10, 60);
const snapshotRate = whole('snapshot-rate', 20, 1, 60);
const maxRooms = whole('max-rooms', 8, 1, 64);
const host = values.host ?? '127.0.0.1';
const allowedOrigin = values.origin ? new URL(values.origin).origin : null;
if (!allowedOrigin && !['127.0.0.1', '::1', 'localhost'].includes(host))
  throw Error('Name the page that may connect with --origin before listening beyond this computer');

/** Connections from one address at a time: a household or an office, not a crowd of one. */
const MAX_PER_IP = 16;
/** Bytes waiting for a client that doesn't read them: a few seconds of snapshots. More, and it is let go. */
const MAX_WAITING = 1 << 20;
const HEARTBEAT_MS = 15_000;

const manager = new AuthServerManager(maxRooms, 60, !!values['trust-proxy']);
const perIp = new Map();

function originOk(origin) {
  if (allowedOrigin) return origin === allowedOrigin;
  return !origin || /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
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
server.maxConnections = maxRooms * teamSize * 2 + 32;
server.headersTimeout = 10_000;

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const refuse = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.on('error', () => socket.destroy());
  if (!originOk(req.headers.origin)) return refuse('403 Forbidden');
  const ip = manager.clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for']);
  if (!manager.allowIp(ip) || (perIp.get(ip) ?? 0) >= MAX_PER_IP) return refuse('429 Too Many Requests');
  let url;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return refuse('400 Bad Request');
  }
  const map = url.searchParams.get('map') ?? 'basin';
  if (!Object.hasOwn(MAPS, map)) return refuse('400 Bad Request');
  wss.handleUpgrade(req, socket, head, (ws) => joined(ws, url.searchParams, map, ip));
});

function joined(ws, query, map, ip) {
  perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
  ws.on('error', () => ws.terminate());
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  const send = (bytes) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_WAITING) return ws.terminate();
    ws.send(bytes);
  };
  const connId = randomUUID();
  let room = null;
  ws.on('message', (data, binary) => {
    if (binary) room?.handleMessage(connId, new Uint8Array(data));
  });
  ws.on('close', () => {
    room?.disconnect(connId);
    const left = perIp.get(ip) - 1;
    if (left > 0) perIp.set(ip, left);
    else perIp.delete(ip);
  });

  room = manager.getOrCreateRoom((query.get('room') || 'frontier-1').slice(0, 32), { map, teamSize, tickRate, snapshotRate, seed: Math.floor(Math.random() * 1e9) });
  if (!room) {
    send(encodeControl({ type: 'error', reason: 'Every room on this server is taken' }));
    return ws.close(1013, 'No room');
  }
  const answer = room.join(
    connId,
    {
      name: (query.get('name') ?? 'Pilot').slice(0, 20),
      role: Number(query.get('role') ?? 0),
      loadout: Number(query.get('loadout') ?? 0),
      partyCode: query.get('party') ?? undefined,
      token: query.get('token') ?? undefined,
    },
    send,
    () => ws.close(1000, 'Idle'),
  );
  if (answer.type === 'error') ws.close(1013, answer.reason);
}

// A connection that vanished without a word doesn't answer: its slot goes into the waiting time for a return.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) ws.terminate();
    else {
      ws.alive = false;
      ws.ping();
    }
  }
}, HEARTBEAT_MS).unref();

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
  console.log(`TETHER shared server ws://${host}:${server.address().port} (${teamSize}v${teamSize}, ${tickRate} steps and ${snapshotRate} snapshots a second)`);
});
