const R = process.env.REPO!;
const { AuthRoom } = await import(R + '/examples/tethered/src/net/authServer.ts');
const { AuthNetClient } = await import(R + '/examples/tethered/src/net/netClient.ts');
const { idleInput } = await import(R + '/examples/tethered/src/sim/world.ts');
for (const lag of [0, 12]) for (const fire of [false, true]) {
  const r = new AuthRoom({ id: 'x', map: 'basin', teamSize: 4, seed: 3 }); r.match.world.dev.freezeBots = true;
  const q: Uint8Array[] = []; const c = new AuthNetClient((b: Uint8Array) => r.handleMessage('c', b));
  const w = r.join('c', { name: 'a' }, (b: Uint8Array) => (lag ? q.push(b.slice()) : c.receive(b)));
  const W = r.match.world, p = W.players[w.playerId]; const v = W.vehicles.find((x: any) => x.kind === 'bike' || x.kind === 'apc'); 
  for (let i = 0; i < 30; i++) r.step();
  v.driver = p.id; p.vehicle = v.id; p.seat = 0; v.team = p.team; const pos0 = { ...v.pos }; let d = 0; let lp = { ...v.pos };
  const hist: number[] = [];
  for (let i = 0; i < 240; i++) { hist.push(W.tick); c.lastAckTick = Math.max(0, W.tick - lag); c.sendInput({ ...idleInput(v.yaw, 0), mz: 1, fire }, 1 / 60); r.step(); d += Math.hypot(v.pos.x - lp.x, v.pos.z - lp.z); lp = { ...v.pos }; }
  console.log(v.kind, 'lag ticks', lag, 'fire held', fire, '-> driven', d.toFixed(1), 'm; still driver', v.driver === p.id);
}
