// Rebuild the lab's reference lap with Node 24 after updating Nightfall navigation.
import { writeFileSync } from 'node:fs';
import { Match } from '../examples/tethered/src/sim/match.ts';
import { GhostTrack } from '../src/experimental/ghostTrack.ts';
const sim = new Match({ map: 'nightfall', seed: 192, humanTeam: -1, difficulty: 'normal' });
const paths = sim.world.players.map(() => new GhostTrack());
for (let t = 0; t < 60 * 45; t++) {
  sim.step();
  for (const p of sim.world.players)
    if (p.alive) paths[p.id].record(sim.world.time, p.pos.x, p.pos.z, p.yaw + Math.PI);
}
let index = 0;
for (let i = 1; i < paths.length; i++) if (paths[i].length > paths[index].length) index = i;
writeFileSync('examples/replay/nightfall.json', JSON.stringify({ player: index, frames: paths[index] }) + '\n');
