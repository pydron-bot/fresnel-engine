// Exercise real WebSockets and the two browser-side replicas against the server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { tetherRoomVersion } from './tether-room-version.ts';
import release from '../examples/tethered/release.json' with { type: 'json' };
import { connectTetherRoom } from '../examples/tethered/src/client/room.ts';
import { roomCheck, ROOM_PROTOCOL, parseControls } from '../examples/tethered/src/client/roomProtocol.ts';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { idleInput } from '../examples/tethered/src/sim/world.ts';

globalThis.__TETHER_RULES__ = tetherRoomVersion();
const origin = 'http://127.0.0.1:4178';
const server = spawn(process.execPath, ['scripts/tether-room.mjs', '--port', '0', '--origin', origin], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let output = '';
server.stdout.on('data', (chunk) => (output += chunk));
async function until(check) {
  const start = performance.now();
  while (!check()) {
    if (server.exitCode !== null || performance.now() - start > 10000)
      throw new Error('Room verification timeout: ' + check);
    await delay(5);
  }
}
const sessions = [];
const nativeSocket = globalThis.WebSocket;
try {
  await until(() => output.includes('\n'));
  const url = output.match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  globalThis.WebSocket = class extends WebSocket {
    constructor(address) {
      super(address, { origin });
    }
  };
  function pilot(name, map = 'yard') {
    const pilot = { match: null, end: null, messages: [] };
    pilot.room = connectTetherRoom({
      name,
      url,
      map,
      status: (message) => pilot.messages.push(message),
      start: (opts) => (pilot.match = new Match(opts)),
      end: (reason) => (pilot.end = reason),
    });
    sessions.push(pilot.room);
    return pilot;
  }
  const first = pilot('quay');
  await until(() => first.messages.includes('Waiting for a second pilot'));
  const second = pilot('quay', 'terminal');
  await until(() => first.room.active && second.room.active);
  const third = pilot('quay');
  await until(() => third.end);
  assert.equal(third.end, 'Room full');
  assert.equal(first.match.world.map.id, 'yard');
  assert.equal(second.match.world.map.id, 'yard');
  assert.equal(first.match.human, 0);
  assert.equal(second.match.human, 1);
  assert.equal(first.match.world.players.filter((p) => !p.bot).length, 2);
  assert.equal(first.match.bots.length, first.match.world.players.length - 2);
  assert(first.match.bots.length > 0);
  const starts = first.match.world.players.slice(0, 2).map((p) => ({ ...p.pos }));
  // A pickup or respawn can refill ammo before tick 120. Observe both shots directly.
  const fired = new Set();
  const sample = (p) => {
    const own = p.match.world.players[p.match.human];
    return { ...idleInput(own.yaw), mz: 1, fire: true };
  };
  for (let i = 0; i < 30; i++) first.room.step(first.match, sample(first));
  await delay(70);
  assert.equal(first.room.report().tick, 0, 'must wait for the second pilot');
  async function advanceTo(target) {
    await until(() => {
      for (const p of [first, second]) {
        assert.equal(p.end, null, p.end);
        if (p.room.report().tick < target && p.room.step(p.match, sample(p)) && p === first) {
          for (const event of p.match.world.events) if (event.type === 'fire') fired.add(event.p);
        }
      }
      return [first, second].every((p) => p.room.report().tick === target);
    });
  }
  await advanceTo(120);
  assert.equal(roomCheck(first.match), roomCheck(second.match));
  for (const [i, p] of first.match.world.players.slice(0, 2).entries()) {
    assert(Math.hypot(p.pos.x - starts[i].x, p.pos.z - starts[i].z) > 0.5);
    assert(fired.has(p.id), 'each pilot fires');
  }
  // Deliberately diverge one client. The next server checkpoint must end both sessions.
  first.match.world.score[0] += 3;
  await until(() => {
    if (!first.end) first.room.step(first.match, sample(first));
    if (!second.end) second.room.step(second.match, sample(second));
    return first.end && second.end;
  });
  assert.match(first.end, /mismatch/);
  assert.equal(second.end, 'Partner left');
  const a = pilot('quay'),
    b = pilot('quay');
  await until(() => a.room.active && b.room.active);
  a.room.close();
  await until(() => b.end);
  assert.equal(b.end, 'Partner left');
  const address =
    url +
    '/?room=events&map=yard&v=' +
    ROOM_PROTOCOL +
    '&release=' +
    release.version +
    '&rules=' +
    globalThis.__TETHER_RULES__;
  const stale = new WebSocket(address.replace(globalThis.__TETHER_RULES__, 'stale'), { origin });
  const [mismatch] = await once(stale, 'close');
  assert.equal(mismatch, 4001);
  const invalid = new WebSocket(address, { origin });
  await once(invalid, 'open');
  const other = pilot('events');
  await until(() => other.room.active);
  invalid.send(JSON.stringify({ seq: 3, input: idleInput() }));
  await until(() => other.end);
  assert.match(other.end, /out-of-order/);
  for (const bad of [{ yaw: NaN }, { pitch: 12 }, { fire: 1 }, { mx: 3 }, { weapon: 8 }, { dodge: -1 }]) {
    assert.equal(parseControls({ ...idleInput(), ...bad }), null);
  }
  assert(!('health' in parseControls({ ...idleInput(), health: 999 })));
  const denied = new WebSocket(address, { origin: 'http://localhost:4150' });
  const [error] = await once(denied, 'error');
  assert.match(error.message, /403/);
  console.log(
    'TETHER rooms passed · 2 operators +',
    first.match.bots.length,
    'bots · 120 paired ticks · movement, fire, ownership, capacity, divergence, reconnect, invalid controls, origin',
  );
} finally {
  for (const room of sessions) room.close();
  globalThis.WebSocket = nativeSocket;
  if (server.exitCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
}
