// Private LAN rooms by default. --database runs a separate quick-play endpoint.
// Both modes advance the same seeded Node 24 simulation as their clients.
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join as joinPath } from 'node:path';
import { isIPv4 } from 'node:net';
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { WebSocketServer, WebSocket } from 'ws';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { arenaChecksum } from '../examples/tethered/src/sim/arenaChecksum.ts';
import { publishedArena } from '../examples/studio/arenas/publish.ts';
import { arenaBytes } from '../examples/studio/arenas/file.ts';
import { arsenalScope } from '../examples/studio/arenas/rules.ts';
import { MAPS, registerMap } from '../examples/tethered/src/sim/map.ts';
import {
  ROOM_LEAD,
  ROOM_PROTOCOL,
  parseControls,
  roomCheck,
  roomOptions,
  validRoomName,
} from '../examples/tethered/src/client/roomProtocol.ts';
import { tetherRoomVersion } from './tether-room-version.ts';
import release from '../examples/tethered/release.json' with { type: 'json' };

const { values } = parseArgs({
  options: {
    arena: { type: 'string', multiple: true },
    lan: { type: 'boolean' },
    origin: { type: 'string' },
    port: { type: 'string' },
    database: { type: 'string' },
    client: { type: 'boolean' },
    bind: { type: 'string' },
  },
});
const hosted = new Map();
if (values.database !== undefined && values.arena) throw Error('Arena files are for private rooms.');
for (const path of values.arena ?? []) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > arenaBytes) throw Error('Choose an arena file under 2 MiB.');
  const arena = publishedArena(readFileSync(path, 'utf8'));
  if (Object.hasOwn(MAPS, arena.id)) throw Error('Duplicate arena id ' + arena.id);
  hosted.set(arena.id, arena);
  registerMap(arena.id, () => structuredClone(arena));
}
const port = Number(values.port ?? 8789);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid room port');
if (values.database !== undefined && (!values.database || !values.origin))
  throw Error('Specify a file and trusted game --origin with --database');
if (values.lan && !values.origin)
  throw Error('Specify the trusted game origin with --origin before enabling LAN access');
const origin = values.origin ? new URL(values.origin).origin : null;
if (origin && !/^https?:\/\//.test(origin)) throw Error('Expected a trusted HTTP or HTTPS origin');
if (values.bind !== undefined && (!isIPv4(values.bind) || values.lan || !origin))
  throw Error('--bind requires a single IPv4 address and --origin, without --lan');
const host = values.bind ?? (values.lan ? '0.0.0.0' : '127.0.0.1');
const pilots = values.database ? new (await import('./tether-pilots.mjs')).Pilots(values.database) : null;
// Optional same-origin standalone build. Resolve only files indexed at startup,
// never a filesystem path supplied by the request. Keep data outside dist-tether.
const assets = new Map();
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
};
if (values.client) {
  if (!pilots) throw Error('--client requires quick play');
  function index(dir, prefix) {
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (file.name.startsWith('.')) continue;
      const path = joinPath(dir, file.name);
      const key = prefix + encodeURIComponent(file.name);
      if (file.isDirectory()) index(path, key + '/');
      if (file.isFile() && Object.hasOwn(types, extname(file.name))) assets.set(key, path);
    }
  }
  index('dist-tether', '/');
  if (!assets.has('/index.html')) throw Error('Build the standalone TETHER client first');
  assets.set('/', assets.get('/index.html'));
}
const server = createServer((req, res) => {
  const file = assets.get(req.url.split('?')[0]);
  if (file && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(200, {
      'Content-Type': types[extname(file)],
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
    return;
  }
  if (!pilots || req.method !== 'GET' || req.url !== '/health') return res.writeHead(404).end();
  const active = [...rooms.values()].filter((room) => room.match).length;
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': origin,
  });
  res.end(JSON.stringify({ version: release.version, waiting: rooms.size - active, active }));
});
if (pilots) {
  server.maxConnections = 32;
  server.headersTimeout = 10000;
}
const ws = new WebSocketServer({
  noServer: true,
  maxPayload: 1024,
  perMessageDeflate: false,
  ...(pilots && { closeTimeout: 3000 }),
});
const rooms = new Map();
const rules = tetherRoomVersion();
const maxRooms = 4;
const maxClients = maxRooms * 2;
const tickMs = 1000 / 60;

// A fixed global ceiling also works behind a reverse proxy. Untrusted
// X-Forwarded-For values must never yield additional registration slots.
function limitPerMinute(limit) {
  const recent = [];
  return () => {
    const now = performance.now();
    while (recent.length && recent[0] <= now - 60000) recent.shift();
    if (recent.length >= limit) return false;
    recent.push(now);
    return true;
  };
}
const allowUpgrade = limitPerMinute(60);
const allowRegistration = limitPerMinute(12);
const linked = new Set();

function allowed(value) {
  if (origin) return value === origin;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(value ?? '');
}
function stop(room, code, message) {
  if (rooms.get(room.name) !== room) return;
  rooms.delete(room.name);
  for (const peer of room.peers) {
    if (pilots) linked.delete(peer.id);
    peer.socket.close(code, message);
  }
}
function send(socket, data) {
  if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 65536) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify(data));
}

function join(client, name, map, id) {
  let room = rooms.get(name);
  if (room?.peers.length === 2) return client.close(4002, 'Room full');
  if (!room) {
    if (rooms.size >= maxRooms) return client.close(4003, 'All rooms occupied');
    room = { name, map, seed: randomInt(1, 1e9), peers: [], match: null, tick: 0, progress: performance.now() };
    rooms.set(name, room);
  }
  const peer = { socket: client, inputs: [], seq: 0, id };
  if (pilots) linked.add(id);
  room.peers.push(peer);
  client.on('close', () => stop(room, 4004, 'Partner left'));
  client.on('message', (data, binary) => {
    if (rooms.get(name) !== room) return;
    let packet;
    try {
      if (!binary) packet = JSON.parse(data.toString());
    } catch {}
    if (pilots && packet?.type === 'cancel') return stop(room, 4004, 'Queue cancelled');
    const controls = parseControls(packet?.input);
    if (
      !room.match ||
      !controls ||
      packet.seq !== peer.seq + 1 ||
      peer.inputs.length >= ROOM_LEAD ||
      (pilots && Object.keys(packet).length !== 2)
    ) {
      stop(room, 4005, 'Invalid or out-of-order controls');
      return;
    }
    peer.inputs.push(controls);
    peer.seq++;
  });
  if (room.peers.length === 1) return send(peer.socket, { type: 'waiting' });
  const arena = hosted.get(room.map);
  room.withRules = arsenalScope(arena ?? {});
  room.match = room.withRules(() => new Match(roomOptions(0, room.map, room.seed)));
  room.progress = performance.now();
  room.next = room.progress;
  const arenaCheck = arenaChecksum(room.match.world.map);
  room.peers.forEach((p, team) =>
    send(p.socket, { type: 'start', team, map: room.map, arenaCheck, seed: room.seed, arena }),
  );
}

function findPilot(client, map) {
  const timeout = setTimeout(() => client.close(4006, 'Pilot login timed out'), 8000);
  client.once('close', () => clearTimeout(timeout));
  client.once('message', (data, binary) => {
    clearTimeout(timeout);
    if (client.readyState !== WebSocket.OPEN) return;
    let packet;
    try {
      if (!binary) packet = JSON.parse(data.toString());
    } catch {}
    if (
      packet?.type !== 'find' ||
      (packet.key !== null && typeof packet.key !== 'string') ||
      Object.keys(packet).length !== 2
    )
      return client.close(4005, 'Expected a pilot login');

    let account;
    try {
      if (packet.key === null) {
        if (!allowRegistration()) return client.close(4008, 'Registration busy. Try again in a minute');
        account = pilots.create();
      } else {
        account = { profile: pilots.login(packet.key) };
      }
    } catch {
      return client.close(4010, 'Pilot storage unavailable');
    }
    if (!account.profile) return client.close(4007, 'Invalid recovery key');
    const id = account.profile.id;
    if (linked.has(id)) return client.close(4009, 'Pilot already linked');
    send(client, { type: 'pilot', ...account });

    // Map insertion order is FIFO. The first pilot chooses the arena,
    // and stays in seat zero even when the second requested another map.
    for (const room of rooms.values()) {
      if (room.match) continue;
      if (room.peers[0].socket.readyState === WebSocket.OPEN) return join(client, room.name, map, id);
      stop(room, 4004, 'Partner left');
    }
    join(client, Symbol(), map, id);
  });
}

function finish(room) {
  let profiles;
  try {
    profiles = pilots.finish(
      room.peers.map((p) => p.id),
      room.match.world,
    );
  } catch {
    return stop(room, 4010, 'Match results could not be saved');
  }
  room.peers.forEach((peer, i) => send(peer.socket, { type: 'pilot', profile: profiles[i] }));
  stop(room, 1000, 'Match complete');
}

server.on('upgrade', (req, socket, head) => {
  // A raw socket: without a listener, a client that drops while being refused takes the server down.
  socket.on('error', () => socket.destroy());
  const refuse = (status) => socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\n\r\n');
  if (!allowed(req.headers.origin)) return refuse('403 Forbidden');
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return refuse('400 Bad Request');
  }
  const name = url.searchParams.get('room');
  const map = url.searchParams.get('map');
  if (!map || !Object.hasOwn(MAPS, map)) return refuse('400 Bad Request');
  if (pilots) {
    const query = url.searchParams;
    if (
      url.pathname !== '/quick' ||
      query.size !== 4 ||
      !['map', 'v', 'release', 'rules'].every((field) => query.has(field))
    )
      return refuse('400 Bad Request');
    if (!allowUpgrade()) return refuse('429 Too Many Requests');
  } else if (url.pathname !== '/' || !name || !validRoomName(name)) return refuse('400 Bad Request');
  if (ws.clients.size >= maxClients) return refuse('503 Service Unavailable');
  ws.handleUpgrade(req, socket, head, (client) => {
    client.on('error', () => client.terminate());
    if (
      url.searchParams.get('v') !== String(ROOM_PROTOCOL) ||
      url.searchParams.get('release') !== release.version ||
      url.searchParams.get('rules') !== rules
    )
      return client.close(4001, 'Game versions differ');
    if (pilots) return findPilot(client, map);
    join(client, name, map);
  });
});

setInterval(() => {
  const now = performance.now();
  for (const room of rooms.values()) {
    if (now - room.progress > (room.match ? 30000 : 120000)) {
      stop(room, 4006, 'Room timed out');
      continue;
    }
    if (!room.match || room.match.world.over || now < room.next) continue;
    // No prediction or stale controls. Advance only on one fresh sample from
    // each player. Never burst through a backlog after a suspended tab resumes.
    if (room.peers.some((p) => !p.inputs.length)) continue;
    room.next = Math.max(now, room.next + tickMs);
    room.progress = now;
    const inputs = room.peers.map((p) => p.inputs.shift());
    room.withRules(() => room.match.step(inputs[0], inputs[1]));
    const tick = ++room.tick;
    const frame = { type: 'frame', tick, inputs };
    if (tick % 60 === 0 || room.match.world.over) frame.check = roomCheck(room.match);
    for (const peer of room.peers) send(peer.socket, frame);
    if (pilots && room.match.world.over) finish(room);
  }
}, 5).unref();

server.listen(port, host, () => console.log('TETHER room server ws://' + host + ':' + server.address().port));
