// Trusted LAN only. Node 24 runs the same seeded TETHER simulation as the clients.
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { WebSocketServer, WebSocket } from 'ws';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { MAPS } from '../examples/tethered/src/sim/map.ts';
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
  options: { lan: { type: 'boolean' }, origin: { type: 'string' }, port: { type: 'string' } },
});
const port = Number(values.port ?? 8789);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid room port');
if (values.lan && !values.origin)
  throw Error('Specify the trusted game origin with --origin before enabling LAN access');
const origin = values.origin ? new URL(values.origin).origin : null;
if (origin && !/^https?:\/\//.test(origin)) throw Error('Expected a trusted HTTP or HTTPS origin');
const host = values.lan ? '0.0.0.0' : '127.0.0.1';
const server = createServer((req, res) => res.writeHead(404).end());
const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
const rooms = new Map();
const rules = tetherRoomVersion();
const maxRooms = 4;
const maxClients = maxRooms * 2;
const tickMs = 1000 / 60;

function allowed(value) {
  if (origin) return value === origin;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(value ?? '');
}
function stop(room, code, message) {
  if (rooms.get(room.name) !== room) return;
  rooms.delete(room.name);
  for (const peer of room.peers) peer.socket.close(code, message);
}
function send(peer, data) {
  if (peer.socket.readyState !== WebSocket.OPEN || peer.socket.bufferedAmount > 65536) {
    peer.socket.terminate();
    return;
  }
  peer.socket.send(JSON.stringify(data));
}

server.on('upgrade', (req, socket, head) => {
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
  if (url.pathname !== '/' || !name || !validRoomName(name) || !map || !Object.hasOwn(MAPS, map))
    return refuse('400 Bad Request');
  if (ws.clients.size >= maxClients) return refuse('503 Service Unavailable');
  ws.handleUpgrade(req, socket, head, (client) => {
    client.on('error', () => client.terminate());
    if (
      url.searchParams.get('v') !== String(ROOM_PROTOCOL) ||
      url.searchParams.get('release') !== release.version ||
      url.searchParams.get('rules') !== rules
    )
      return client.close(4001, 'Game versions differ');
    let room = rooms.get(name);
    if (room?.peers.length === 2) return client.close(4002, 'Room full');
    if (!room) {
      if (rooms.size >= maxRooms) return client.close(4003, 'All rooms occupied');
      room = { name, map, seed: randomInt(1, 1e9), peers: [], match: null, tick: 0, progress: performance.now() };
      rooms.set(name, room);
    }
    const peer = { socket: client, inputs: [], seq: 0 };
    room.peers.push(peer);
    client.on('close', () => stop(room, 4004, 'Partner left'));
    client.on('message', (data, binary) => {
      if (rooms.get(name) !== room) return;
      let packet;
      try {
        if (!binary) packet = JSON.parse(data.toString());
      } catch {}
      const controls = parseControls(packet?.input);
      if (!room.match || !controls || packet.seq !== peer.seq + 1 || peer.inputs.length >= ROOM_LEAD) {
        stop(room, 4005, 'Invalid or out-of-order controls');
        return;
      }
      peer.inputs.push(controls);
      peer.seq++;
    });
    if (room.peers.length === 1) return send(peer, { type: 'waiting' });
    room.match = new Match(roomOptions(0, room.map, room.seed));
    room.progress = performance.now();
    room.next = room.progress;
    room.peers.forEach((p, team) => send(p, { type: 'start', team, map: room.map, seed: room.seed }));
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
    room.match.step(inputs[0], inputs[1]);
    const tick = ++room.tick;
    const frame = { type: 'frame', tick, inputs };
    if (tick % 60 === 0 || room.match.world.over) frame.check = roomCheck(room.match);
    for (const peer of room.peers) send(peer, frame);
  }
}, 5).unref();

server.listen(port, host, () => console.log('TETHER room server ws://' + host + ':' + server.address().port));
