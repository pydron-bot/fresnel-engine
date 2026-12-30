/** Minimal two-window WebRTC P2P room demo using short room codes and binary `RTCDataChannel` packets. */
import {
  generateRoomCode,
  normalizeRoomCode,
  WebRTCRoomClient,
  WebRTCRoomHost,
  type RoomPeerHandle,
} from '../../src/experimental/net/rooms';

const statusEl = document.getElementById('status')!;
const codeEl = document.getElementById('room-code')!;
const joinInput = document.getElementById('join-code') as HTMLInputElement;
const canvas = document.getElementById('arena') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

interface Actor { x: number; y: number; color: string; label: string }
const actors = new Map<string, Actor>();
let myId = 'local';
let role: 'none' | 'host' | 'client' = 'none';
let host: WebRTCRoomHost | null = null;
let client: WebRTCRoomClient | null = null;
const hostPeers = new Map<string, RoomPeerHandle>();
const keys = new Set<string>();
let packetsRx = 0;

const myActor: Actor = { x: 180 + Math.random() * 140, y: 130, color: '#4aa3ff', label: 'YOU' };
actors.set(myId, myActor);

function encodePos(id: string, x: number, y: number): Uint8Array {
  const idBytes = new TextEncoder().encode(id.slice(0, 16));
  const buf = new Uint8Array(9 + idBytes.length);
  const dv = new DataView(buf.buffer);
  dv.setFloat32(0, x, true);
  dv.setFloat32(4, y, true);
  buf[8] = idBytes.length;
  buf.set(idBytes, 9);
  return buf;
}

function decodePos(bytes: Uint8Array): { id: string; x: number; y: number } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const x = dv.getFloat32(0, true);
  const y = dv.getFloat32(4, true);
  const len = bytes[8] ?? 0;
  const id = new TextDecoder().decode(bytes.subarray(9, 9 + len));
  return { id, x, y };
}

function setStatus(text: string, ok = false) {
  statusEl.textContent = text;
  statusEl.className = ok ? 'ok' : '';
}

function startHost(code = generateRoomCode(6)) {
  client?.close(); client = null;
  host?.close(); hostPeers.clear();
  role = 'host';
  myId = 'host';
  actors.clear();
  myActor.color = '#46c88a';
  myActor.label = 'HOST';
  actors.set(myId, myActor);
  codeEl.textContent = code;
  joinInput.value = code;
  host = new WebRTCRoomHost({ room: code });
  host.onPeerJoin = (peer) => {
    hostPeers.set(peer.id, peer);
    setStatus(`Connected! Room ${code} · ${hostPeers.size} peer(s) over WebRTC`, true);
  };
  host.onPeerLeave = (id) => {
    hostPeers.delete(id);
    actors.delete(id);
    setStatus(`Room ${code} · ${hostPeers.size} peer(s)`);
  };
  host.onMessage = (_peerId, bytes) => {
    const p = decodePos(bytes);
    packetsRx++;
    actors.set(p.id, { x: p.x, y: p.y, color: '#f5b942', label: p.id.slice(-4) });
    for (const [id, peer] of hostPeers) if (id !== _peerId) peer.send(bytes);
  };
  setStatus(`Hosting room ${code} — enter this code in another window.`);
}

function startJoin(rawCode: string) {
  const code = normalizeRoomCode(rawCode);
  if (code.length < 4) return setStatus('Enter a valid room code first.');
  host?.close(); host = null; hostPeers.clear();
  client?.close();
  role = 'client';
  codeEl.textContent = code;
  client = new WebRTCRoomClient({ room: code });
  myId = client.clientId;
  actors.clear();
  myActor.color = '#f5b942';
  myActor.label = 'PEER';
  actors.set(myId, myActor);
  client.onOpen = () => setStatus(`Connected to room ${code} over WebRTC!`, true);
  client.onClose = () => setStatus(`Disconnected from room ${code}.`);
  client.onMessage = (bytes) => {
    const p = decodePos(bytes);
    packetsRx++;
    actors.set(p.id, { x: p.x, y: p.y, color: p.id === 'host' ? '#46c88a' : '#4aa3ff', label: p.id === 'host' ? 'HOST' : p.id.slice(-4) });
  };
  setStatus(`Joining room ${code}…`);
}

document.getElementById('btn-host')!.addEventListener('click', () => startHost());
document.getElementById('btn-join')!.addEventListener('click', () => startJoin(joinInput.value));
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect();
  myActor.x = ((e.clientX - r.left) / r.width) * canvas.width;
  myActor.y = ((e.clientY - r.top) / r.height) * canvas.height;
});

function tick() {
  const sp = 3.2;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) myActor.x -= sp;
  if (keys.has('KeyD') || keys.has('ArrowRight')) myActor.x += sp;
  if (keys.has('KeyW') || keys.has('ArrowUp')) myActor.y -= sp;
  if (keys.has('KeyS') || keys.has('ArrowDown')) myActor.y += sp;
  myActor.x = Math.max(18, Math.min(canvas.width - 18, myActor.x));
  myActor.y = Math.max(18, Math.min(canvas.height - 18, myActor.y));

  const pkt = encodePos(myId, myActor.x, myActor.y);
  if (role === 'host') {
    for (const peer of hostPeers.values()) peer.send(pkt);
  } else if (role === 'client' && client?.connected) {
    client.send(pkt);
  }

  ctx.fillStyle = '#090e15';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#182436';
  for (let x = 0; x < canvas.width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
  for (let y = 0; y < canvas.height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
  for (const a of actors.values()) {
    ctx.fillStyle = a.color;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e7eef9';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(a.label, a.x, a.y - 20);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

(window as unknown as { __rooms?: unknown }).__rooms = {
  host: (code?: string) => startHost(code),
  join: (code: string) => startJoin(code),
  moveTo: (x: number, y: number) => { myActor.x = x; myActor.y = y; },
  state: () => ({ role, room: codeEl.textContent, actors: [...actors.entries()], packetsRx, connected: role === 'host' ? hostPeers.size > 0 : Boolean(client?.connected) }),
};
