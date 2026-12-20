// Node 24 loopback only. The proxy modifies whole application frames, since
// WebSocket itself presents a reliable ordered byte stream.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import { createBaySession, BAY_SNAPSHOT_INTERVAL_MS } from '../src/experimental/baySession.ts';

const room = 'recovery';
const proxy = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(proxy, 'listening');
const relay = spawn(
  process.execPath,
  [fileURLToPath(new URL('./bay-relay.mjs', import.meta.url)), '--port', '0', '--constrain'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);
const sockets = new Set();
const waitFor = async (test) => {
  const end = performance.now() + BAY_SNAPSHOT_INTERVAL_MS + 4000;
  while (!test()) {
    if (relay.exitCode !== null || performance.now() > end) throw Error('Timeout: ' + test);
    await sleep(10);
  }
};
let watch, downstream, oldPose, droppedAt;
try {
  let output = '';
  relay.stdout.on('data', (s) => (output += s));
  await waitFor(() => output.includes('\n'));
  const port = output.match(/127\.0\.0\.1:(\d+)/)[1];
  const endpoint = 'ws://127.0.0.1:' + port + '?room=' + room;
  let sent = 0;
  proxy.on('connection', (client) => {
    downstream = client;
    const upstream = new WebSocket(endpoint);
    sockets.add(upstream);
    const queue = [];
    client.on('error', () => client.terminate());
    upstream.on('error', () => upstream.terminate());
    client.on('close', () => upstream.terminate());
    upstream.on('close', () => client.terminate());
    upstream.on('open', () => queue.forEach((frame) => upstream.send(frame)));
    client.on('message', (data) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data.toString());
      else if (upstream.readyState === WebSocket.CONNECTING) queue.push(data.toString());
    });
    upstream.on('message', (data) => {
      const text = data.toString();
      const frame = JSON.parse(text);
      if (frame.type === 'snapshot' && frame.open && droppedAt === undefined) {
        droppedAt = performance.now();
        return;
      }
      if (frame.type === 'pose' && frame.id === 'pilot') oldPose = text;
      const delay = [28, 13, 43, 21][sent++ % 4];
      setTimeout(() => {
        if (client.readyState === WebSocket.OPEN) client.send(text);
      }, delay);
    });
  });
  watch = createBaySession(room, 'ws://127.0.0.1:' + proxy.address().port);
  await waitFor(() => watch.status === 'online');
  // Repeat until a receipt arrives after the initial snapshot.
  watch.update(0.2, 0, 0, false);
  await waitFor(() => watch.metrics.rttSamples > 0);
  const pilot = new WebSocket(endpoint);
  sockets.add(pilot);
  const frames = [];
  pilot.on('message', (data) => frames.push(JSON.parse(data.toString())));
  await waitFor(() => frames.length > 0);
  const move = (inputSequence, z, open = false) =>
    pilot.send(JSON.stringify({ v: 1, type: 'pose', room, id: 'pilot', x: 0, z, open, inputSequence }));
  move(1, 0);
  await waitFor(() => watch.players.length === 1);
  await sleep(210);
  // Lose input #2 and deliver it late. Neither it nor the duplicate #3 may
  // activate the gate. The accepted #4 confirms the gap did not stall play.
  move(3, -6);
  move(2, -6, true);
  move(3, -6, true);
  move(4, -6);
  await waitFor(() => frames.some((f) => f.type === 'authority' && f.inputSequence === 4));
  assert.deepEqual(
    frames.filter((f) => f.type === 'authority').map((f) => f.inputSequence),
    [1, 3, 4],
  );
  assert(!frames.some((f) => f.type === 'snapshot' && f.open));
  move(5, -6, true);
  await waitFor(() => droppedAt !== undefined);
  assert(!watch.open);
  await waitFor(() => watch.open);
  const recoveryMs = Math.round(performance.now() - droppedAt);
  pilot.close();
  await waitFor(() => watch.players.length === 0);
  const before = watch.metrics.staleDropped;
  downstream.send(oldPose);
  await waitFor(() => watch.metrics.staleDropped > before);
  assert.equal(watch.players.length, 0);
  const first = downstream;
  const start = performance.now();
  first.terminate();
  await waitFor(() => downstream !== first && watch.status === 'online');
  const reconnectMs = Math.round(performance.now() - start);
  assert(watch.open);
  watch.update(0.2, 0, 0, false);
  await waitFor(() => watch.metrics.rttMs !== null);
  assert(watch.metrics.bytesSent > 0 && watch.metrics.bytesReceived > 0);
  console.log('Bay loopback', { recoveryMs, reconnectMs, ...watch.metrics });
} finally {
  watch?.dispose();
  for (const client of proxy.clients) client.terminate();
  for (const socket of sockets) socket.terminate();
  proxy.close();
  if (relay.exitCode === null && !relay.signalCode) {
    const exit = once(relay, 'exit');
    relay.kill();
    await exit;
  }
}
