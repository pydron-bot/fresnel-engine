// Node 24. Single-process room service for trusted networks.
import { createServer } from 'node:http';
import { createBayAuthority } from '../src/experimental/bayAuthority.ts';
import { parseArgs } from 'node:util';
import { WebSocketServer, WebSocket } from 'ws';
import {
  parseBayPayload,
  withinPierReach,
  BAY_PROTOCOL_VERSION as v,
  BAY_PEER_TTL_MS,
  BAY_SNAPSHOT_INTERVAL_MS,
  BAY_MAX_PAYLOAD_BYTES,
  BAY_MAX_PEERS,
} from '../src/experimental/baySession.ts';

const { values } = parseArgs({
  options: {
    lan: { type: 'boolean' },
    constrain: { type: 'boolean' },
    port: { type: 'string' },
    origin: { type: 'string' },
    state: { type: 'string' },
    'idle-seconds': { type: 'string' },
  },
});
const port = Number(values.port ?? 8787);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid port');
const ttl = Number(values['idle-seconds'] ?? 300);
if (!Number.isInteger(ttl) || ttl < 1 || ttl > 86400) throw Error('Idle expiry must be 1 to 86400 seconds');
const ttlMs = ttl * 1000;
const host = values.lan ? '0.0.0.0' : '127.0.0.1';
if (values.lan && !values.origin) throw Error('Specify the trusted browser origin with --origin for a LAN relay');
const origin = values.origin ? new URL(values.origin).origin : null;
const MAX_ROOMS = 32;
const validRoom = (name) => typeof name === 'string' && /^[a-zA-Z0-9._:-]{1,64}$/.test(name);
const rooms = new Map();

function makeRoom(open = false, expires = 0) {
  return { open, expires, revision: 0, peers: new Set(), byId: new Map(), recent: new Map() };
}

// Store just the gate and its expiry. Each write commits before we acknowledge an opening.
let save, remove;
let storageError = false;
function store(statement, ...args) {
  if (!statement) return true;
  try {
    statement.run(...args);
    storageError = false;
    return true;
  } catch (error) {
    if (!storageError) console.error('Could not persist gate state', error.message);
    storageError = true;
    return false;
  }
}
if (values.state) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(values.state);
  db.exec('CREATE TABLE IF NOT EXISTS bay_gates(room TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  db.prepare('DELETE FROM bay_gates WHERE expires <= ?').run(Date.now());
  save = db.prepare('INSERT OR REPLACE INTO bay_gates(room,expires) VALUES (?,?)');
  remove = db.prepare('DELETE FROM bay_gates WHERE room = ?');
  for (const row of db
    .prepare('SELECT room,expires FROM bay_gates ORDER BY expires DESC LIMIT ?')
    .all(MAX_ROOMS)) {
    if (validRoom(row.room)) rooms.set(row.room, makeRoom(true, Math.min(row.expires, Date.now() + ttlMs)));
  }
}

function renew(name, room, now) {
  room.expires = now + ttlMs;
  return store(save, name, room.expires);
}

function prune(now) {
  for (const [name, room] of rooms) {
    for (const [id, entry] of room.recent) {
      if (entry.expires <= now) room.recent.delete(id);
    }
    if (!room.peers.size && room.expires <= now) {
      rooms.delete(name);
      if (room.open) store(remove, name);
    } else if (room.open && room.peers.size && room.expires <= now + ttlMs / 2) {
      renew(name, room, now);
    }
  }
}

function send(ws, message) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 65536) return ws.terminate();
  ws.send(JSON.stringify(message));
}

function snapshot(name, room) {
  return { v, type: 'snapshot', room: name, open: room.open };
}

function connect(ws, name) {
  const room = rooms.get(name) ?? makeRoom();
  rooms.set(name, room);
  const now = Date.now();
  const player = { ws, pose: null, seen: now, lastSnapshot: now };
  room.peers.add(player);
  let authority;
  let latestInput = 0;
  let last = now,
    count = 0;
  ws.on('error', () => ws.terminate());
  ws.on('close', () => {
    room.peers.delete(player);
    if (player.pose) {
      const id = player.pose.id;
      room.byId.delete(id);
      if (authority) {
        if (room.recent.size >= BAY_MAX_PEERS) room.recent.delete(room.recent.keys().next().value);
        room.recent.set(id, {
          x: player.pose.x,
          z: player.pose.z,
          expires: Date.now() + Math.min(ttlMs, BAY_PEER_TTL_MS),
        });
      }
      room.revision++;
      for (const peer of room.peers) send(peer.ws, { v, type: 'leave', room: name, id, revision: room.revision });
    }
    if (!room.peers.size) {
      if (room.open) renew(name, room, Date.now());
      else if (room.recent.size) room.expires = Date.now() + Math.min(ttlMs, BAY_PEER_TTL_MS);
      else rooms.delete(name);
    }
  });

  // One authoritative frame, then a bounded sequence of ordinary peer frames.
  send(ws, snapshot(name, room));
  for (const peer of room.peers) {
    if (peer.pose && now - peer.seen < BAY_PEER_TTL_MS) send(ws, peer.pose);
  }
  ws.on('message', (buf, binary) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (now - last >= 1000) {
      last = now;
      count = 0;
    }
    if (++count > 60 || binary) return ws.close(1008);
    let msg = parseBayPayload(buf.toString(), name);
    if (!msg || (player.pose && player.pose.id !== msg.id)) return ws.close(1008);
    if (msg.type === 'leave') return ws.close(1000);
    if (!player.pose) {
      if (room.byId.has(msg.id)) return ws.close(1008);
      room.byId.set(msg.id, player);
      if (values.constrain) {
        const cached = room.recent.get(msg.id);
        room.recent.delete(msg.id);
        authority = createBayAuthority(cached && cached.expires > now ? cached : undefined);
      }
    }
    // Once a peer declares input order, reject duplicates and regressions
    // before they can spend movement credit or repeat a gate action.
    const inputSequence = msg.inputSequence;
    if (latestInput && (!inputSequence || inputSequence <= latestInput)) return;
    if (inputSequence) latestInput = inputSequence;
    delete msg.inputSequence;
    player.seen = now;
    const accepted = authority?.accept(msg, performance.now());
    if (accepted) {
      msg = { ...msg, x: accepted.x, z: accepted.z };
      send(ws, { v, type: 'authority', room: name, id: msg.id, ...accepted, inputSequence });
    }
    // A clipped request may cross the gate radius. Require an accepted action at the pier.
    if (msg.open && !accepted?.limited && !room.open && withinPierReach(msg.x, msg.z)) {
      if (!renew(name, room, now)) return ws.close(1011, 'Gate persistence unavailable');
      room.open = true;
      for (const peer of room.peers) send(peer.ws, snapshot(name, room));
    } else if (msg.open) {
      send(ws, snapshot(name, room));
    }
    // A pose is never a gate update. Late joiners get the snapshot above.
    player.pose = { ...msg, open: false, revision: ++room.revision };
    for (const peer of room.peers) if (peer !== player) send(peer.ws, player.pose);
  });
}

const server = createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end();
  res
    .writeHead(storageError ? 503 : 200, { 'content-type': 'application/json' })
    .end(JSON.stringify({ rooms: rooms.size, clients: wss.clients.size }));
});
const wss = new WebSocketServer({ noServer: true, maxPayload: BAY_MAX_PAYLOAD_BYTES, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  const from = req.headers.origin;
  if (origin ? from !== origin : from && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(from))
    return socket.destroy();
  let name;
  try {
    name = new URL(req.url, 'http://localhost').searchParams.get('room');
  } catch {
    return socket.destroy();
  }
  if (!validRoom(name)) return socket.destroy();
  prune(Date.now());
  if (!rooms.has(name) && rooms.size >= MAX_ROOMS) return socket.destroy();
  if ((rooms.get(name)?.peers.size ?? 0) >= BAY_MAX_PEERS) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => connect(ws, name));
});

setInterval(
  () => {
    const now = Date.now();
    prune(now);
    for (const [name, room] of rooms)
      for (const player of room.peers) {
        if (now - player.seen >= 30000) player.ws.terminate();
        else if (now - player.lastSnapshot >= BAY_SNAPSHOT_INTERVAL_MS) {
          player.lastSnapshot = now;
          send(player.ws, snapshot(name, room));
        }
      }
  },
  Math.min(1000, ttlMs / 3),
).unref();
server.listen(port, host, () => console.log('Bay relay listening on ' + host + ':' + server.address().port));
