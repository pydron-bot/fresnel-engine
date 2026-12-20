// Exercise the real quick-play protocol, including the last frame and payout.
// Shorten the match clock in the test processes only. No server test flags.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { tetherRoomVersion } from './tether-room-version.ts';
import release from '../examples/tethered/release.json' with { type: 'json' };
import { ROOM_PROTOCOL, roomCheck, roomOptions } from '../examples/tethered/src/client/roomProtocol.ts';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { DEFAULT_SETTINGS, idleInput } from '../examples/tethered/src/sim/world.ts';

const origin = 'http://127.0.0.1:4178';
const rules = tetherRoomVersion();
const withoutOrigin = spawnSync(process.execPath, ['scripts/tether-room.mjs', '--database', ':memory:'], {
  encoding: 'utf8',
  timeout: 5000,
});
assert.match(withoutOrigin.stderr, /--origin/);

const directory = mkdtempSync(join(tmpdir(), 'tether-quick-'));
const db = join(directory, 'pilots.db');
DEFAULT_SETTINGS.timeLimit = 0.25;
const server = spawn(
  process.execPath,
  [
    '--input-type=module',
    '--eval',
    `import { DEFAULT_SETTINGS } from './examples/tethered/src/sim/world.ts';
   DEFAULT_SETTINGS.timeLimit = ${DEFAULT_SETTINGS.timeLimit};
   await import('./scripts/tether-room.mjs');`,
    '--',
    '--port',
    '0',
    '--origin',
    origin,
    '--database',
    db,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000 },
);

let output = '';
server.stdout.on('data', (data) => (output += data));
const sockets = new Set();
async function until(check) {
  const start = performance.now();
  while (!check()) {
    if (server.exitCode !== null || performance.now() - start > 10000)
      throw new Error('Quick play timeout: ' + check);
    await delay(5);
  }
}

try {
  await until(() => output.includes('\n'));
  const url = output.match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  const address =
    url + '/quick?' + new URLSearchParams({ map: 'yard', v: ROOM_PROTOCOL, rules, release: release.version });
  async function health(waiting, active) {
    const request = await fetch(url.replace('ws:', 'http:') + '/health');
    assert.equal(request.status, 200);
    assert.deepEqual(await request.json(), { version: release.version, waiting, active });
  }
  async function denied(endpoint, status, from = origin) {
    const socket = new WebSocket(endpoint, { origin: from });
    try {
      const [error] = await once(socket, 'error', { signal: AbortSignal.timeout(5000) });
      assert(error.message.includes(String(status)), error.message);
    } finally {
      socket.terminate();
    }
  }
  async function connect(endpoint = address) {
    const socket = new WebSocket(endpoint, { origin });
    sockets.add(socket);
    const messages = [];
    socket.on('message', (data) => messages.push(JSON.parse(data)));
    const closed = once(socket, 'close').then(([code]) => {
      sockets.delete(socket);
      return code;
    });
    await once(socket, 'open');
    return {
      socket,
      closed,
      send: (value) => socket.send(JSON.stringify(value)),
      async read(type) {
        await until(() => messages.length || !sockets.has(socket));
        const message = messages.shift();
        assert.equal(message?.type, type);
        return message;
      },
    };
  }
  async function find(key = null, map = 'yard') {
    const peer = await connect(address.replace('map=yard', 'map=' + map));
    peer.send({ type: 'find', key });
    const pilot = await peer.read('pilot');
    if (key === null) assert.match(pilot.key, /^[a-zA-Z0-9_-]{43}$/);
    else assert(!('key' in pilot));
    assert(!('digest' in pilot.profile));
    return { ...peer, ...pilot };
  }
  async function reject(value, code) {
    const peer = await connect();
    peer.send(value);
    assert.equal(await peer.closed, code);
  }

  await health(0, 0);
  await denied(address, 403, 'http://localhost:4178');
  await denied(address.replace('/quick', '/') + '&room=hidden', 400);
  await denied(address + '&key=secret', 400);
  await denied(address.replace('map=yard', 'map=range'), 400);
  assert.equal(await (await connect(address.replace(rules, 'stale'))).closed, 4001);
  const binary = await connect();
  binary.socket.send(Buffer.from(JSON.stringify({ type: 'find', key: null })));
  assert.equal(await binary.closed, 4005);
  await reject({ type: 'find', key: null, xp: 999 }, 4005);
  await reject({ type: 'find', key: 'X'.repeat(43) }, 4007);

  const first = await find();
  await first.read('waiting');
  await health(1, 0);
  await reject({ type: 'find', key: first.key }, 4009);
  first.send({ type: 'cancel' });
  assert.equal(await first.closed, 4004);
  await health(0, 0);

  const before = await find(first.key);
  await before.read('waiting');
  const second = await find();
  await before.read('start');
  await second.read('start');
  second.send({ type: 'finish', winner: 1, kills: 999, xp: 999 });
  assert.equal(await before.closed, 4005);
  assert.equal(await second.closed, 4005);
  await health(0, 0);

  const a = await find(first.key);
  assert.deepEqual(a.profile, first.profile);
  await a.read('waiting');
  const b = await find(second.key, 'terminal');
  assert.deepEqual(b.profile, second.profile);
  const start = await a.read('start');
  assert.equal(start.map, 'yard');
  assert.equal(start.team, 0);
  assert.deepEqual(await b.read('start'), { ...start, team: 1 });
  await health(0, 1);
  await reject({ type: 'find', key: second.key }, 4009);
  const replica = new Match(roomOptions(0, start.map, start.seed));
  assert(replica.bots.length > 0);
  for (let seq = 1; !replica.world.over; seq++) {
    assert(seq <= 30);
    a.send({ seq, input: { ...idleInput(), kills: 999, xp: 999 } });
    b.send({ seq, input: idleInput() });
    const frame = await a.read('frame');
    assert.deepEqual(await b.read('frame'), frame);
    assert.equal(frame.tick, seq);
    assert(!('kills' in frame.inputs[0]) && !('xp' in frame.inputs[0]));
    replica.step(...frame.inputs);
    if (replica.world.over) assert.equal(frame.check, roomCheck(replica));
  }
  for (const [slot, peer] of [a, b].entries()) {
    const packet = await peer.read('pilot');
    const { kills, deaths } = replica.world.players[slot];
    const wins = Number(replica.world.winner === slot);
    const xp = 60 + Math.max(0, kills) * 10 + (wins ? 100 : replica.world.winner < 0 ? 40 : 0);
    assert.deepEqual(packet, {
      type: 'pilot',
      profile: { ...peer.profile, games: 1, kills: Math.max(0, kills), deaths, wins, xp },
    });
    assert.equal(await peer.closed, 1000);
    peer.saved = packet.profile;
  }
  await health(0, 0);

  // A disconnected player can recover on a new socket. An abandoned game cannot pay out.
  const linked = await find(first.key);
  assert.deepEqual(linked.profile, a.saved);
  const other = await find(second.key);
  assert.deepEqual(other.profile, b.saved);
  await other.read('start');
  linked.socket.close();
  assert.equal(await other.closed, 4004);
  await linked.closed;
  await health(0, 0);

  // Pending logins count toward the socket ceiling even before a pilot is linked.
  const pending = await Promise.all(Array.from({ length: 8 }, () => connect()));
  await denied(address, 503);
  await Promise.all(
    pending.map((peer) => {
      peer.socket.close();
      return peer.closed;
    }),
  );
  for (let count = 2; count < 12; count++) {
    const peer = await find();
    await peer.read('waiting');
    peer.send({ type: 'cancel' });
    await peer.closed;
  }
  await reject({ type: 'find', key: null }, 4008);
  const returning = await find(second.key);
  assert.deepEqual(returning.profile, b.saved);
  console.log(
    'TETHER quick play passed · FIFO, login, origin, cancellation, limits, authority, final frame, credit and recovery',
  );
} finally {
  for (const socket of sockets) socket.terminate();
  if (server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  rmSync(directory, { recursive: true, force: true });
}
