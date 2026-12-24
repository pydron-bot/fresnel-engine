// What main.ts:498-505 does in a private room: spawnTarget/dropPos set on the local world only; the relay strips both.
const R = process.env.REPO!;
const { Match } = await import(R + '/examples/tethered/src/sim/match.ts');
const { roomOptions, roomCheck, parseControls } = await import(R + '/examples/tethered/src/client/roomProtocol.ts');
const { idleInput } = await import(R + '/examples/tethered/src/sim/world.ts');
for (const pick of [null, 'drop', 'base'] as const) for (const map of ['yard', 'basin']) {
  const a = new Match(roomOptions(0, map, 5)), b = new Match(roomOptions(1, map, 5)); let bad = 0, deaths = 0;
  if (pick) { const p = a.world.players[a.human]; p.spawnTarget = pick; if (pick === 'drop') p.dropPos = { x: 0, y: 0, z: 0 }; }
  for (let t = 1; t <= 60 * 120 && !bad; t++) {
    const i = [0, 1].map((k) => parseControls({ ...idleInput(t * 0.01, 0), mz: 1, use: false, ability: false, spawnTarget: pick ?? undefined })!);
    a.step(i[0], i[1]); b.step(i[1], i[0]);
    if (t % 60 === 0 && roomCheck(a) !== roomCheck(b)) bad = t; deaths = a.world.players[a.human].deaths;
  }
  console.log('pick', pick, map, bad ? `MISMATCH at ${bad / 60} s, after death ${deaths}` : `in step for 120 s, ${deaths} deaths`);
}
