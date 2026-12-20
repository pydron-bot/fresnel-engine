// Loopback test of the optional constrained relay. Node 24.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createBaySession } from '../src/experimental/baySession.ts';

const script = fileURLToPath(new URL('./bay-relay.mjs', import.meta.url));
const proc = spawn(process.execPath, [script, '--port', '0', '--constrain'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
const sockets = new Set();
const room = 'trial';
const waitFor = async (condition) => {
  const stop = Date.now() + 4000;
  while (!condition()) {
    if (proc.exitCode !== null || Date.now() > stop) throw Error('Relay test timed out: ' + condition);
    await sleep(8);
  }
};
let endpoint;
async function join() {
  const socket = new WebSocket(endpoint + '?room=' + room);
  sockets.add(socket);
  const inbox = [];
  socket.on('message', (data) => inbox.push(JSON.parse(data.toString())));
  const take = async (type) => {
    await waitFor(() => inbox.length > 0);
    const frame = inbox.shift();
    assert.equal(frame.room, room);
    assert.equal(frame.type, type);
    return frame;
  };
  await take('snapshot');
  return {
    socket,
    take,
    send(id, x, z, open = false) {
      socket.send(JSON.stringify({ v: 1, room, id, type: 'pose', x, z, open }));
    },
  };
}
let session;
try {
  let output = '';
  proc.stdout.on('data', (s) => (output += s));
  await waitFor(() => output.includes('\n'));
  const port = output.match(/127\.0\.0\.1:(\d+)/)[1];
  endpoint = 'ws://127.0.0.1:' + port;
  const one = await join(),
    watch = await join();
  one.send('pilot', 0, -9, true);
  assert.deepEqual(await one.take('authority'), {
    type: 'authority',
    room,
    id: 'pilot',
    v: 1,
    x: 0,
    z: 0,
    sequence: 1,
    limited: true,
    resumed: false,
  });
  assert.equal((await one.take('snapshot')).open, false);
  assert.equal((await watch.take('pose')).z, 0);
  await sleep(215);
  one.send('pilot', 0, -9, true);
  assert.equal((await one.take('authority')).z, -6);
  assert.equal((await one.take('snapshot')).open, false);
  assert.equal((await watch.take('pose')).z, -6);
  one.socket.close();
  await watch.take('leave');
  watch.socket.close();
  await once(watch.socket, 'close');
  const back = await join();
  back.send('pilot', 50, 0);
  const receipt = await back.take('authority');
  assert.equal(receipt.resumed, true);
  assert.equal(receipt.z, -6);
  assert.equal(receipt.x, 0);
  back.send('pilot', 0, -6, true);
  assert.equal((await back.take('authority')).limited, false);
  assert.equal((await back.take('snapshot')).open, true);
  session = createBaySession(room, endpoint);
  session.update(0, 500, 500, false);
  await waitFor(() => session.authority?.limited);
  assert.equal(session.authority.x, 0);
  assert.equal(session.players[0].z, -6);
  session.dispose();
  assert.equal(session.authority, null);
  const malformed = await join();
  const closing = once(malformed.socket, 'close');
  malformed.send('tester', 1201, 0);
  assert.equal((await closing)[0], 1008);
  console.log('Bay authority verified: corrected replication, gate, resume, session and bounds');
} finally {
  session?.dispose();
  for (const socket of sockets) socket.terminate();
  if (proc.exitCode === null) {
    const exit = once(proc, 'exit');
    proc.kill();
    await exit;
  }
}
