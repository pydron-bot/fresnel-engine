const R = process.env.REPO!;
const { AuthRoom } = await import(R + '/examples/tethered/src/net/authServer.ts');
const P = await import(R + '/examples/tethered/src/net/protocol.ts');
for (const role of [0, 0.5, null] as never[]) {
  const r = new AuthRoom({ id: 'x', map: 'yard', teamSize: 6, reconnectGraceSec: 1, seed: 3 });
  const w = r.join('c', { name: 'a', role: 0 }, () => {});
  r.handleMessage('c', P.encodeControl({ type: 'loadout', role, loadout: 0 }));
  const p = r.match.world.players[w.playerId];
  p.alive = false; p.respawnAt = 0; r.step(); r.step();
  console.log('role', JSON.stringify(role), 'primaries', JSON.stringify(p.has), 'role stored', p.role);
  r.disconnect('c');
  try { for (let i = 0; i < 3600; i++) r.step(); console.log(' bot takes over: ok, humans', r.humanCount, 'bots', r.match.bots.length); } catch (e) { console.log(' SERVER THROWS:', String((e as Error).stack).split('\n').slice(0, 4).join(' | ')); }
}
