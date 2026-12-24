const R = process.env.REPO!;
const { AuthRoom, AuthServerManager } = await import(R + '/examples/tethered/src/net/authServer.ts');
const P = await import(R + '/examples/tethered/src/net/protocol.ts');
const { AuthNetClient } = await import(R + '/examples/tethered/src/net/netClient.ts');
const { idleInput } = await import(R + '/examples/tethered/src/sim/world.ts');
const enc = (o: unknown) => P.encodeControl(o as never);
const sec = (n: string) => console.log('\n## ' + n);
const mk = (o = {}) => new AuthRoom({ id: 'x', map: 'yard', teamSize: 4, ...o });

sec('A. role values from join/loadout');
for (const role of [0.5, null, [], '1', NaN, -1, 9] as never[]) {
  const r = mk(); let err = '';
  try {
    const w = r.join('c', { name: 'a', role: 0 }, () => {});
    r.handleMessage('c', enc({ type: 'loadout', role, loadout: 0 }));
    const p = r.match.world.players[w.playerId];
    p.health = 0; r.match.world.time = 5; p.alive = false; p.respawnAt = 0;
    for (let i = 0; i < 400; i++) r.step();
  } catch (e) { err = String(e); }
  console.log('loadout role', JSON.stringify(role), '->', err || 'ok');
}
for (const role of [0.5, 1.5]) {
  const r = mk(); let err = '';
  try { const w = r.join('c', { name: 'a', role }, () => {}); for (let i = 0; i < 1200; i++) r.step(); console.log('role in world', r.match.world.players[w.playerId].role); } catch (e) { err = String((e as Error).stack).split('\n').slice(0, 3).join(' '); }
  console.log('join role', role, '->', err || 'ok');
}

sec('B. tokens guessable from outside (default seed, as the server script starts it)');
{
  const real = mk({ seed: undefined }); const twin = mk({ seed: undefined });
  const a = real.join('victim', { name: 'V' }, () => {}); const g = twin.join('z', { name: 'z' }, () => {});
  console.log('victim token', a.token, 'guess', g.token, 'equal', a.token === g.token);
  real.disconnect('victim');
  const h = real.join('thief', { name: 'T', token: g.token }, () => {});
  console.log('thief gets victim slot', h.playerId === a.playerId, 'name kept', real.match.world.players[h.playerId].name);
}

sec('C. reload + reconnect: a new client counts inputs from 1');
{
  const r = mk({ seed: 3 }); const w0: Uint8Array[] = [];
  let c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c1', b));
  const w = r.join('c1', { name: 'A' }, (b: Uint8Array) => c.receive(b));
  const id = w.playerId;
  r.match.world.dev.freezeBots = true;
  const run = (n: number) => { const p = r.match.world.players[id]; let d = 0; for (let i = 0; i < n; i++) { c.sendInput({ ...idleInput(i * 0.02, 0), mz: 1 }, 1 / 60); r.step(); d += Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z); } return +d.toFixed(2); };
  console.log('moved in 5 s before', run(300)); run(3300);
  r.disconnect('c1'); r.step();
  c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c2', b));
  r.join('c2', { name: 'A', token: w.token }, (b: Uint8Array) => c.receive(b));
  const p = r.match.world.players[id]; const y0 = p.yaw;
  console.log('after 60 s play + reload: turns for 10 s, yaw changed by', (run(600), +(p.yaw - y0).toFixed(3)), '| moved', run(300), '| server lastSeq', r.clients.get(id).lastSeq, 'client seq', c.seq);
}

sec('D. 30 Hz rooms (32v32 default): match clock against real time');
for (const tickRate of [60, 30]) {
  const r = mk({ tickRate, timeLimit: 600 }); for (let i = 0; i < 10 * tickRate; i++) r.step();
  console.log(tickRate + ' Hz: 10 s of server time ->', r.match.world.time.toFixed(2), 's of game time');
}
{
  const r = mk({ tickRate: 30, seed: 5 }); let c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c', b)); const w = r.join('c', { name: 'A' }, (b: Uint8Array) => c.receive(b));
  let seen = 0; const s = r.clients.get(w.playerId); let last = 0;
  for (let i = 0; i < 300; i++) { c.sendInput({ ...idleInput(0, 0), jump: i % 7 === 0 }, 1 / 60); c.sendInput(idleInput(0, 0), 1 / 60); r.step(); }
  console.log('client at 60 inputs/s, room at 30: queue length now', s.inputQueue.length, 'of 12 (=', (s.inputQueue.length / 30 * 1000).toFixed(0), 'ms of extra input lag); half of all inputs thrown away');
}
{
  const r = mk({ tickRate: 60, seed: 5 }); const c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c', b)); const w = r.join('c', { name: 'A' }, (b: Uint8Array) => c.receive(b));
  const s = r.clients.get(w.playerId);
  for (let i = 0; i < 12; i++) r.step(); for (let i = 0; i < 12; i++) c.sendInput(idleInput(0, 0), 1 / 60);
  for (let i = 0; i < 600; i++) { c.sendInput(idleInput(0, 0), 1 / 60); r.step(); }
  console.log('60 Hz, one 200 ms network hiccup, 10 s later: queue still', s.inputQueue.length, 'inputs');
}

sec('E. lag compensation in round 2');
{
  const r = mk({ seed: 7, lobbySec: 1, timeLimit: 600 }); const c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c', b)); const w = r.join('c', { name: 'A' }, (b: Uint8Array) => c.receive(b));
  for (let i = 0; i < 3000; i++) { c.sendInput(idleInput(0, 0), 1 / 60); r.step(); }
  r.match.world.endMatch(0); for (let i = 0; i < 90; i++) r.step();
  for (let i = 0; i < 600; i++) { c.sendInput(idleInput(0, 0), 1 / 60); r.step(); }
  const s = [...r.clients.values()][0];
  console.log('round 2 tick', r.match.world.tick, 'slot.lastAckTick', s.lastAckTick, '-> rewind', s.lastAckTick >= r.match.world.tick ? 'OFF' : 'on', '| client lastAckTick', c.lastAckTick);
}

sec('F. player goes silent but stays connected (pause, background tab)');
{
  const r = mk({ seed: 9 }); r.match.world.dev.freezeBots = true; const c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c', b)); const w = r.join('c', { name: 'A' }, (b: Uint8Array) => c.receive(b));
  const p = r.match.world.players[w.playerId];
  for (let i = 0; i < 10; i++) { c.sendInput({ ...idleInput(p.yaw, 0), mz: 1 }, 1 / 60); r.step(); }
  let moving = 0; for (let i = 0; i < 1800; i++) { r.step(); if (Math.hypot(p.vel.x, p.vel.z) > 0.5) moving++; }
  const s = r.clients.get(w.playerId); console.log('30 s with no input at all: still pushing forward mz=', s.lastInput.mz, 'ticks in motion', moving, 'of 1800');
}

sec('G. rooms, rate limit, votes');
{
  const m = new AuthServerManager(8, 60, true);
  for (let i = 0; i < 8; i++) m.getOrCreateRoom('junk' + i, { map: 'yard', teamSize: 4 });
  for (let i = 0; i < 60 * 60 * 2; i++) if (i % 60 === 0) m.stepAll();
  console.log('8 empty rooms made by one visitor; real player asks for frontier-1 ->', m.getOrCreateRoom('frontier-1', { map: 'yard', teamSize: 4 }), '| delete/expire method:', Object.getOwnPropertyNames(AuthServerManager.prototype).join(','));
  let ok = 0; for (let i = 0; i < 5000; i++) if (m.allowIp(m.clientIp('10.0.0.1', `1.2.${i >> 8}.${i & 255}, 203.0.113.9`), 1000)) ok++;
  console.log('trust-proxy: 5000 connects in one instant from one client with a forged X-Forwarded-For, allowed:', ok, '| rateHits kept', m.rateHits.size);
  m.allowIp('zz', 1e12); console.log('rateHits an age later', m.rateHits.size);
}
{
  const r = mk({ seed: 7, lobbySec: 15, teamSize: 8 }); let out = 0; const ids: string[] = [];
  for (let i = 0; i < 16; i++) { ids.push('c' + i); r.join('c' + i, { name: 'n' + i }, (b: Uint8Array) => (out += b.byteLength)); }
  r.match.world.endMatch(0); r.step(); out = 0; const v = enc({ type: 'vote', map: r.voteOptions[0] });
  for (let i = 0; i < 10000; i++) r.handleMessage('c0', v);
  console.log('10000 repeated votes, bytes in', v.byteLength * 10000, 'bytes out', out, 'x', (out / (v.byteLength * 10000)).toFixed(1));
}
sec('H. junk packets');
{
  const r = mk(); r.join('c', { name: 'a' }, () => {}); let n = 0;
  const j = [[], [1], [2], [3], [3, 0x7b], [9, 9], Array(20).fill(255), [1, ...Array(19).fill(255)]].map((x) => new Uint8Array(x));
  for (const s of ['null', '5', '"x"', '[]', '{"type":"__proto__"}', '{"__proto__":{"polluted":1},"type":"vote","map":"__proto__"}', '{"type":"loadout"}', '['.repeat(60000)]) j.push(new Uint8Array([3, ...new TextEncoder().encode(s)]));
  for (const b of j) try { r.handleMessage('c', b); r.step(); } catch (e) { n++; console.log('threw', String(e)); }
  for (let i = 0; i < 20000; i++) { const b = new Uint8Array(20); crypto.getRandomValues(b); b[0] = 1; b.set([i & 255, i >> 8, 0, 0], 1); try { r.handleMessage('c', b); r.step(); } catch (e) { n++; console.log('fuzz threw', String((e as Error).stack).slice(0, 300)); break; } }
  const p = [...r.clients.values()][0]; console.log('throws', n, 'polluted', ({} as never)['polluted'], 'pos finite', Object.values(r.match.world.players[p.playerId].pos).every(Number.isFinite));
}
