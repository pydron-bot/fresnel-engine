const R = process.env.REPO!;
const { AuthRoom } = await import(R + '/examples/tethered/src/net/authServer.ts');
const P = await import(R + '/examples/tethered/src/net/protocol.ts');
const { AuthNetClient } = await import(R + '/examples/tethered/src/net/netClient.ts');
const { idleInput } = await import(R + '/examples/tethered/src/sim/world.ts');
const enc = (o: unknown) => P.encodeControl(o as never);
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
// 1. after a new round: does the client still know which operator it drives?
for (const leaver of [false, true]) {
  const r = new AuthRoom({ id: 'x', map: 'yard', teamSize: 4, seed: 5, lobbySec: 1 });
  const cs = [0, 1, 2, 3].map((k) => { const c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c' + k, b)); r.join('c' + k, { name: 'P' + k }, (b: Uint8Array) => c.receive(b)); return c; });
  for (let i = 0; i < 60; i++) r.step(); if (leaver) r.disconnect('c0'); r.match.world.endMatch(0); for (let i = 0; i < 120; i++) r.step();
  console.log('leaver', leaver, 'phase', r.health().phase, 'client thinks', cs.map((c: any) => c.playerId), 'server drives', [0, 1, 2, 3].map((k) => r.connToPlayer.get('c' + k)));
}
// 2. fuzz: hostile roles plus every button, on every map
const { MAPS } = await import(R + '/examples/tethered/src/sim/map.ts');
for (const map of Object.keys(MAPS)) for (const role of [0, 0.5, null, '2', [1]] as never[]) {
  const r = new AuthRoom({ id: 'x', map, teamSize: 4, seed: 9 }); let err = '', i = 0;
  const w = r.join('c', { name: 'a', role: role as never }, () => {}); r.handleMessage('c', enc({ type: 'loadout', role, loadout: 1 }));
  try { for (; i < 2400; i++) { const b = new Uint8Array(20); for (let k = 0; k < 20; k++) b[k] = rnd() * 256; b[0] = 1; new DataView(b.buffer).setUint32(1, i + 1, true); r.handleMessage('c', b); r.step(); const p = r.match.world.players[w.playerId]; if (![p.pos.x, p.pos.y, p.pos.z, p.yaw].every(Number.isFinite)) { err = 'NaN position'; break; } } }
  catch (e) { err = String((e as Error).stack).split('\n').slice(0, 4).join(' | '); }
  if (err || map === 'yard') console.log('fuzz', map, 'role', JSON.stringify(role), '->', err ? 'tick ' + i + ' ' + err : 'ok');
}
// 3. same extras seen by the others: weapons a "half" role owns
for (const role of [0, 0.5]) { const r = new AuthRoom({ id: 'x', map: 'yard', teamSize: 4, seed: 9 }); const w = r.join('c', { name: 'a' }, () => {}); r.handleMessage('c', enc({ type: 'loadout', role, loadout: 0 })); const p = r.match.world.players[w.playerId]; p.alive = false; p.respawnAt = 0; for (let i = 0; i < 400 && !p.alive; i++) r.step(); console.log('role', role, 'alive', p.alive, 'owns', p.has.map((h: boolean, i: number) => (h ? i : '')).join(' '), 'armour', p.armour); }
