// Node 24. Development relay only. Explicit LAN opt-in, no public server or persistent identity.
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { WebSocketServer, WebSocket } from 'ws';
import { parseBayPayload, BAY_MAX_PAYLOAD_BYTES, BAY_MAX_PEERS } from '../src/experimental/baySession.ts';

const { values } = parseArgs({
  options: { lan: { type: 'boolean' }, port: { type: 'string' }, origin: { type: 'string' } },
});
const port = Number(values.port ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');
const host = values.lan ? '0.0.0.0' : '127.0.0.1';
if (values.lan && !values.origin) throw Error('Specify the trusted browser origin with --origin for a LAN relay');
const origin = values.origin ? new URL(values.origin).origin : null;
const rooms = new Map();
const server = createServer((req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end();
  res
    .writeHead(200, { 'content-type': 'application/json' })
    .end(JSON.stringify({ rooms: rooms.size, clients: wss.clients.size }));
});
const wss = new WebSocketServer({ noServer: true, maxPayload: BAY_MAX_PAYLOAD_BYTES, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  const from = req.headers.origin;
  if (from && (origin ? from !== origin : !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(from)))
    return socket.destroy();
  let room;
  try {
    room = new URL(req.url, 'http://localhost').searchParams.get('room');
  } catch {
    return socket.destroy();
  }
  if (!room || !/^[a-zA-Z0-9._:-]{1,64}$/.test(room)) return socket.destroy();
  if (!rooms.has(room) && rooms.size >= 32) return socket.destroy();
  if ((rooms.get(room)?.size ?? 0) >= BAY_MAX_PEERS) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    const peers = rooms.get(room) ?? new Set();
    rooms.set(room, peers);
    peers.add(ws);
    let last = Date.now(),
      count = 0,
      identity;
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      peers.delete(ws);
      if (!peers.size) rooms.delete(room);
    });
    ws.on('message', (buf, binary) => {
      if (Date.now() - last > 1000) {
        last = Date.now();
        count = 0;
      }
      if (++count > 60 || binary) return ws.close(1008);
      const msg = parseBayPayload(buf.toString(), room);
      if (!msg || (identity && identity !== msg.id)) return ws.close(1008);
      identity = msg.id;
      const data = JSON.stringify(msg);
      for (const peer of peers)
        if (peer !== ws && peer.readyState === WebSocket.OPEN && peer.bufferedAmount < 65536) peer.send(data);
    });
  });
});
server.listen(port, host, () => console.log('Bay relay listening on ' + host + ':' + port));
