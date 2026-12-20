// Node 24 loopback integration. Uses a private temporary SQLite database and an ephemeral port.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createBaySession, BAY_PROTOCOL_VERSION as v } from '../src/experimental/baySession.ts';

const tmp = await mkdtemp(join(tmpdir(), 'bay-relay-'));
let relay, endpoint;
const clients = new Set();

async function until(condition) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw Error('Timed out waiting for ' + condition);
    await wait(10);
  }
}

async function start() {
  const script = fileURLToPath(new URL('./bay-relay.mjs', import.meta.url));
  relay = spawn(
    process.execPath,
    [script, '--port', '0', '--state', join(tmp, 'rooms.sqlite'), '--idle-seconds', '2'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let output = '';
  relay.stdout.on('data', (data) => {
    output += data;
  });
  await until(() => output.includes('\n') || relay.exitCode !== null);
  const port = output.match(/listening on 127\.0\.0\.1:(\d+)/);
  assert.ok(port, output);
  endpoint = 'ws://127.0.0.1:' + port[1];
}
async function stop() {
  for (const client of clients) client.terminate();
  clients.clear();
  if (relay && relay.exitCode === null && !relay.signalCode) {
    const done = once(relay, 'exit');
    relay.kill('SIGTERM');
    await done;
  }
}

async function joinRoom(room, open) {
  const client = new WebSocket(endpoint + '?room=' + room);
  clients.add(client);
  const queue = [];
  client.on('message', (buf) => queue.push(JSON.parse(buf.toString())));
  const take = async (type) => {
    await until(() => queue.length > 0);
    const frame = queue.shift();
    assert.equal(frame.type, type);
    assert.equal(frame.room, room);
    return frame;
  };
  assert.deepEqual(await take('snapshot'), { type: 'snapshot', v, room, open });
  return {
    client,
    take,
    pose: (id, x, z, open) => client.send(JSON.stringify({ type: 'pose', v, room, id, x, z, open })),
  };
}

try {
  await start();
  const one = await joinRoom('pier', false);
  one.pose('pilot', 1200, -1200, true);
  assert.equal((await one.take('snapshot')).open, false);
  const two = await joinRoom('pier', false);
  assert.equal((await two.take('pose')).x, 1200);
  one.pose('pilot', 5, -9, true);
  assert.equal((await one.take('snapshot')).open, true);
  assert.equal((await two.take('snapshot')).open, true);
  assert.equal((await two.take('pose')).open, false);
  const duplicate = await joinRoom('pier', true);
  duplicate.pose('pilot', 0, -9, false);
  assert.equal((await once(duplicate.client, 'close'))[0], 1008);
  const other = await joinRoom('inland', false);
  one.client.terminate();
  assert.equal((await two.take('leave')).id, 'pilot');
  other.pose('pilot', 100, 0, true);
  assert.equal((await other.take('snapshot')).open, false);
  const session = createBaySession('inland', endpoint);
  try {
    await until(() => session.status === 'online' && session.players.length === 1);
    assert.equal(session.open, false);
    assert.equal(session.players[0].id, 'pilot');
    assert.equal(session.requestGate(0, 0), false);
    assert.equal(session.requestGate(0, -9), true);
    await until(() => session.open);
    other.client.close();
    await until(() => session.players.length === 0);
  } finally {
    session.dispose();
  }
  await stop();
  await start();
  const restored = await joinRoom('pier', true);
  restored.client.close();
  await once(restored.client, 'close');
  await wait(2150);
  await joinRoom('pier', false);
  console.log(
    'Bay relay passed · gate distance, room isolation, peer snapshot, leave, duplicate ID, restart, expiry',
  );
} finally {
  await stop();
  await rm(tmp, { recursive: true, force: true });
}
