/** What navigation costs on this machine: `npm run bench:navigation`. Nothing is drawn. */
import { cpus } from 'node:os';
import { buildNavTile, senseClearLine, findNavPath, NavAgents, navColliders, navHeightfield, NavMesh, Senses } from '../src/ai/navigation';
import { CollisionWorld } from '../src/physics/collision';

let seed = 7;
const r = (lo: number, hi: number): number => lo + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (hi - lo);
const times = (n: number, f: (i: number) => void): string => {
  const t = Array.from({ length: n }, (_, i) => {
    const from = performance.now();
    f(i);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  return `${(t.reduce((a, b) => a + b, 0) / n).toFixed(2)} (95th percentile ${t[Math.floor(n * 0.95)].toFixed(2)})`;
};

const world = new CollisionWorld(), cars = new CollisionWorld();
for (let i = 0; i < 60; i++) {
  if (i % 2) world.addOrientedBox(`house ${i}`, r(-30, 30), r(-30, 30), r(1, 6), r(1, 6), r(0, 3), 'solid', 4, 0);
  else world.addCircle(`pillar ${i}`, r(-30, 30), r(-30, 30), r(0.3, 1.5), 'solid', 4, 0);
}
const geometry = [navHeightfield(2, 2, [0, 0, 0, 0], [70, 70]), navColliders(world.queryRadius(0, 0, 100))];
const mesh = new NavMesh(), tiles = [-2, -1, 0, 1].flatMap((z) => [-2, -1, 0, 1].map((x): [number, number] => [x, z]));
const free = () => mesh.nearest(r(-30, 30), 0, r(-30, 30), 6)!;
console.log(`${cpus()[0]?.model}, Node ${process.version}. 64 × 64 m with 60 houses and pillars, 20 cm cells. ms:`);
const built = tiles.map(([x, z]) => buildNavTile({}, x, z, geometry));
console.log(`build a tile of 16 m      ${times(48, (i) => (built[i % 16] = buildNavTile({}, ...tiles[i % 16], geometry)))}`);
console.log(`mount one                 ${times(48, (i) => mesh.mount(built[i % 16]))}`);
console.log(`park a car                ${times(300, (i) => (mesh.block(cars.addOrientedBox('car', r(-25, 25), r(-25, 25), 2, 4.4, i, 'solid', 1.5, 0)), mesh.refresh()))}`);
mesh.unblock('car');
console.log(`find a way                ${times(1000, () => findNavPath(mesh, free(), free()))}`);
for (const n of [20, 200]) {
  const agents = new NavAgents(mesh);
  for (let i = 0; i < n; i++) agents.add({ position: free() });
  const all = agents.agents;
  console.log(`a tick of ${String(n).padEnd(3)} agents      ${times(1800, (i) => (all[i % n].go(free()), agents.update(1 / 60)))}`);
}
const senses = new Senses(senseClearLine(world));
for (let i = 0; i < 50; i++) Object.assign(senses.watcher(`w${i}`), { x: r(-30, 30), z: r(-30, 30) });
for (let i = 0; i < 20; i++) Object.assign(senses.target(`t${i}`), { x: r(-30, 30), z: r(-30, 30) });
console.log(`50 watchers, 20 targets   ${times(1200, () => senses.update(1 / 60))}`);
