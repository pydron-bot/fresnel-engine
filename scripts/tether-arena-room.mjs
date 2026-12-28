// Exercise a hosted arena from disk through two independent room replicas.
// Each pilot builds its simulation from the received file alone.
import assert from 'node:assert/strict';
import { connectTetherRoom } from '../examples/tethered/src/client/room.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { tetherRoomVersion } from './tether-room-version.ts';
import { stockArena } from '../examples/studio/arenas/stock.ts';
import { publishedArena } from '../examples/studio/arenas/publish.ts';
import { arsenalScope } from '../examples/studio/arenas/rules.ts';
import { registerMap } from '../examples/tethered/src/sim/map.ts';
import { Match, forgetMap } from '../examples/tethered/src/sim/match.ts';
import { idleInput } from '../examples/tethered/src/sim/world.ts';
import { ROOM_PROTOCOL, roomOptions, roomCheck } from '../examples/tethered/src/client/roomProtocol.ts';
import release from '../examples/tethered/release.json' with { type: 'json' };

const dir = mkdtempSync(join(tmpdir(), 'arena-'));
const path = join(dir, 'arena.json');
const map = 'custom:slow-fire';
const source = {
  ...stockArena('yard'),
  id: map,
  name: 'Slow fire',
  arsenal: { scatter: { refire: 3, damage: 1 } },
};
writeFileSync(path, JSON.stringify(source));
const origin = 'http://127.0.0.1:4178';
const server = spawn(
  process.execPath,
  ['scripts/tether-room.mjs', '--port', '0', '--origin', origin, '--arena', path],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);
const sockets = [];
const clients = [];
const nativeSocket = globalThis.WebSocket;
globalThis.__TETHER_RULES__ = tetherRoomVersion();
const timed = AbortSignal.timeout(30000);
try {
  const [line] = await once(server.stdout, 'data', { signal: timed });
  const base = line.toString().match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  const address =
    base +
    '/?' +
    new URLSearchParams({
      room: 'range',
      map,
      v: String(ROOM_PROTOCOL),
      release: release.version,
      rules: tetherRoomVersion(),
    });
  function pilot() {
    const socket = new WebSocket(address, { origin });
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      let match,
        scope,
        tick = 0,
        shots = 0;
      timed.addEventListener('abort', () => reject(Error('Timed out at ' + tick)), { once: true });
      socket.on('error', reject);
      socket.on('close', () => reject(Error('Closed at ' + tick)));
      socket.on('message', (bytes) => {
        try {
          const msg = JSON.parse(bytes);
          if (msg.type === 'waiting') return;
          if (msg.type === 'start') {
            assert.equal(msg.map, map);
            const arena = publishedArena(JSON.stringify(msg.arena));
            assert.equal(arena.id, msg.map);
            assert.deepEqual(arena.arsenal, source.arsenal);
            registerMap(arena.id, () => structuredClone(arena));
            forgetMap(arena.id);
            scope = arsenalScope(arena);
            match = scope(() => new Match(roomOptions(msg.team, arena.id, msg.seed)));
          } else {
            assert.equal(msg.type, 'frame');
            assert.equal(msg.tick, ++tick);
            const team = match.human;
            scope(() => match.step(msg.inputs[team], msg.inputs[1 - team]));
            shots += match.world.events.filter((e) => e.type === 'fire' && e.p === team).length;
            if (tick % 60 === 0) assert.equal(roomCheck(match), msg.check);
            if (tick === 120) {
              assert.equal(shots, 1);
              resolve(msg.check);
              return;
            }
          }
          socket.send(
            JSON.stringify({
              seq: tick + 1,
              input: { ...idleInput(match.world.players[match.human].yaw), fire: true },
            }),
          );
        } catch (e) {
          reject(e);
        }
      });
    });
  }
  const [a, b] = await Promise.all([pilot(), pilot()]);
  assert.equal(a, b);
  console.log('Hosted JSON · 2 replicas · 120 ticks · one shot per pilot · both server checkpoints match');
  // The regular browser client compares its own file before it creates either replica.
  globalThis.WebSocket = class extends WebSocket {
    constructor(url) {
      super(url, { origin });
    }
  };
  const local = publishedArena(JSON.stringify(source));
  function joinGame(name) {
    const game = {};
    game.client = connectTetherRoom({
      url: base,
      name,
      map,
      status: () => {},
      start: (opts) => (game.match = new Match(opts)),
      end: (reason) => (game.failure = reason),
    });
    clients.push(game.client);
    return game;
  }
  async function until(check) {
    while (!check()) await delay(5, null, { signal: timed });
  }
  registerMap(map, () => ({ ...structuredClone(local), scoreLimit: local.scoreLimit + 1 }));
  forgetMap(map);
  const wrong = [joinGame('different'), joinGame('different')];
  await until(() => wrong.every((g) => g.failure));
  for (const g of wrong) {
    assert.match(g.failure, /Arena files differ/);
    assert.equal(g.match, undefined);
  }
  registerMap(map, () => structuredClone(local));
  forgetMap(map);
  const same = [joinGame('matching'), joinGame('matching')];
  await until(() => {
    for (const g of same) {
      assert.equal(g.failure, undefined);
      if (g.match && g.match.world.tick < 120)
        g.client.step(g.match, { ...idleInput(g.match.world.players[g.match.human].yaw), fire: true });
    }
    return same.every((g) => g.client.report().tick === 120);
  });
  assert.equal(roomCheck(same[0].match), roomCheck(same[1].match));
  console.log('Browser room clients · altered file rejected before start · identical files in sync at 120 ticks');
} finally {
  globalThis.WebSocket = nativeSocket;
  for (const client of clients) client.close();
  for (const socket of sockets) socket.close();
  if (server.exitCode === null) {
    const done = once(server, 'exit');
    server.kill();
    await done;
  }
  rmSync(dir, { recursive: true, force: true });
}
