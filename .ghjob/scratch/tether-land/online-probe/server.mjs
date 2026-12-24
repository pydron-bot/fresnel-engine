import { spawn } from 'node:child_process'; import net from 'node:net'; import { readFileSync } from 'node:fs'; import { setTimeout as d } from 'node:timers/promises';
const R = process.env.REPO; const s = spawn(process.execPath, ['--experimental-transform-types', '--no-warnings', R + '/scripts/tether-auth-server.mjs', '--port', '0', '--team-size', '4'], { stdio: ['ignore', 'pipe', 'pipe'] });
let out = '', err = ''; s.stdout.on('data', (c) => (out += c)); s.stderr.on('data', (c) => (err += c));
for (let i = 0; i < 200 && !out.includes('\n'); i++) await d(50); console.log(out.trim()); const port = +out.match(/:(\d+)/)[1];
const rss = () => Math.round(+readFileSync(`/proc/${s.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] / 1024);
const health = async () => (await fetch(`http://127.0.0.1:${port}/health`)).json();
function open(q, h = '') { return new Promise((res) => { const k = net.connect(port, '127.0.0.1', () => k.write(`GET /?${q} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n${h}\r\n`)); k.on('error', () => {}); k.once('data', (b) => res([k, b.toString('latin1').split('\r\n')[0]])); }); }
function frame(p, op = 2) { const h = p.length < 126 ? Buffer.from([0x80 | op, 0x80 | p.length]) : p.length < 65536 ? Buffer.from([0x80 | op, 0xfe, p.length >> 8, p.length & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 0xff; b.writeBigUInt64BE(BigInt(p.length), 2); return b; })(); return Buffer.concat([h, Buffer.from([0, 0, 0, 0]), p]); }
const ctl = (o) => frame(Buffer.concat([Buffer.from([3]), Buffer.from(JSON.stringify(o))]));
try {
  console.log('published page origin ->', (await open('room=a&map=yard', 'Origin: https://pydron-bot.github.io\r\n'))[1]);
  console.log('bad map ->', (await open('room=a&map=__proto__'))[1]);
  const [ok] = await open('room=a&map=yard&name=ok'); let got = 0; ok.on('data', (b) => (got += b.length));
  for (const [n, b] of [['huge length', Buffer.from([0x82, 0xff, 255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0])], ['random', Buffer.from(Array.from({ length: 4000 }, () => Math.random() * 256))], ['deep json', frame(Buffer.concat([Buffer.from([3]), Buffer.from('['.repeat(60000))]))], ['null', ctl(null)]]) { const [k] = await open('room=a&map=yard'); k.write(b); await d(200); console.log('after', n, '- server alive', s.exitCode === null); k.destroy(); }
  const r0 = rss(); const [slow] = await open('room=a&map=yard&name=slow'); slow.pause(); const big = ctl({ type: 'ping', t: 'x'.repeat(60000) });
  let sent = 0; const t = Date.now(); while (Date.now() - t < 6000 && rss() < 900) { for (let i = 0; i < 20; i++) { slow.write(big); sent += big.length; } await d(5); }
  console.log(`one client that never reads and sends pings for ${((Date.now() - t) / 1000).toFixed(1)} s: server memory ${r0} -> ${rss()} MB, sent ${(sent / 1e6).toFixed(0)} MB; still connected ${(await health()).humans}`);
  slow.destroy(); await d(500);
  for (let i = 0; i < 7; i++) (await open('room=junk' + i + '&map=yard'))[0].destroy();
  await d(1000); const h = await health(); console.log('7 rooms opened and left: rooms', h.rooms, 'humans', h.humans, 'bots still thinking', h.bots); console.log('next player for a new room ->', (await open('room=mine&map=yard'))[1]);
  let codes = {}; for (let i = 0; i < 12; i++) { const [k, c] = await open('room=a&map=yard'); codes[c] = (codes[c] ?? 0) + 1; await d(20); if (i < 11) k.destroy(); }
  console.log('12 quick joins and leaves', codes, 'room a:', (await health()).details.find((x) => x.id === 'a'));
} finally { console.log('exit code', s.exitCode, err.slice(0, 300)); s.kill(); }
process.exit(0);
