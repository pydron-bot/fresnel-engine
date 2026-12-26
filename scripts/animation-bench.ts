/**
 * What animated people cost, without a renderer: `npm run bench:animation`. Times are per character and update, the
 * middle one of many, in µs; garbage is what a long run leaves on the heap, per character and update, in bytes.
 */
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AnimCharacter, Animator } from '../src/animation/index';
import { AnimPhysics, CharacterBatch, HUMANOID_BODY, humanoidDims } from '../src/kits/characters/index';
import { NearPeople } from '../examples/curbside-city/people/near';
import { Somebody } from '../examples/curbside-city/people/somebody';
import { GRAPH, makeLibrary, WALK } from '../examples/features/animation/visit';

setFlagsFromString('--expose_gc');
const gc = runInNewContext('gc') as () => void;
const dims = humanoidDims(), library = makeLibrary(dims), DT = 1 / 60;
const handle = { x: 0.3, y: 1, z: 0.4 };

interface Case { name: string; make: (i: number, shared: Animator<any>) => (dt: number, tick: number) => void } // eslint-disable-line @typescript-eslint/no-explicit-any
const animator = (shared: Animator<any>): Animator<any> => new Animator(library, shared.shared); // eslint-disable-line @typescript-eslint/no-explicit-any
const cases: Case[] = [
  { name: 'Idle', make: (_, s) => { const a = animator(s); return (dt) => a.update(dt); } },
  { name: 'Between walking and running', make: (_, s) => { const a = animator(s); a.set('speed', (WALK + 5.5) / 2); return (dt) => a.update(dt); } },
  { name: 'The same, waving, in the middle of a change', make: (i, s) => {
    const a = animator(s);
    a.set('speed', WALK * 1.5);
    return (dt, t) => {
      if ((t + i) % 15 === 0) a.set('wave', !a.get('wave'));
      a.update(dt);
    };
  } },
  { name: 'Walking, with feet, eyes and a hand on something', make: (i, s) => {
    const a = animator(s), c = new AnimCharacter(a, { body: HUMANOID_BODY }), on = { get position() { return at; }, quaternion: { x: 0, y: 0, z: 0, w: 1 } };
    const at = { x: 0, y: 0, z: 0 }, target = { ...handle, on };
    a.set('speed', WALK);
    c.place({ x: i, z: 0, yaw: 0 });
    c.reach('left', target);
    c.look(target);
    return (dt) => {
      at.x = c.x;
      at.z = c.z;
      c.update(dt);
    };
  } },
  { name: 'Walking on uneven ground, moved by the game', make: (i, s) => {
    const a = animator(s), c = new AnimCharacter(a, { body: { ...HUMANOID_BODY, shoe: [0.07, 0.17] }, groundAt: (x, z) => 0.05 * Math.sin(x * 3 + z * 2) }), at = { x: i, z: 0, yaw: 0 };
    a.set('speed', WALK);
    c.place(at);
    c.tipAhead = 0.05;
    c.twist = 0.4;
    return (dt) => {
      at.z += WALK * dt;
      c.carry(at);
      c.update(dt);
    };
  } },
  { name: 'Under forces (DMS)', make: (i, s) => {
    const c = new AnimCharacter(animator(s), { body: HUMANOID_BODY }), p = new AnimPhysics(c, { standing: 'ground', quiet: Infinity });
    c.place({ x: i, z: 0, yaw: 0 });
    c.update(DT);
    p.push({ x: 0, y: 0, z: 15 });
    return (dt) => c.update(dt);
  } },
];

/** Curbside's people: posed from the clips of the crowd (`CharacterModel`), and with an `AnimCharacter` over that pose. */
const crowd = new CharacterBatch('', 'person', 256, 192, true);
{
  // The model's pictures are not wanted here, and would need a browser.
  Object.assign(globalThis, { self: globalThis, createImageBitmap: () => Promise.resolve({ width: 1, height: 1, close() {} }) });
  const file = readFileSync(fileURLToPath(new URL('../examples/public/assets/curbside/ped_slim.glb', import.meta.url)));
  const { scene, animations } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  crowd.useModel(scene, animations);
}
const walkers = (near: boolean): Case['make'] => (i) => {
  const who = new Somebody(i, crowd.create({}));
  let z = 0;
  return (dt) => {
    who.at(i, (z += WALK * dt), 0, dt);
    if (near && !who.near) {
      const body = new NearPeople('phone', () => 0);
      body.begin();
      body.see(who, 5, true, 1);
      body.end(dt);
    }
    who.model.root.position.set(who.x, 0, who.z);
    who.model.update(dt, who.pace, false, Infinity, true);
  };
};
cases.push(
  { name: 'Curbside: somebody in the crowd', make: walkers(false) },
  { name: 'Curbside: the same near the camera', make: walkers(true) },
);

console.info(`Node ${process.version}, ${cpus()[0].model.trim()}, ${library.skeleton.size} bones\n`);
console.info('| | 1 | 20 | 100 | Garbage |\n|---|---|---|---|---|');
for (const c of cases) {
  const cells: string[] = [];
  let garbage = '';
  for (const count of [1, 20, 100]) {
    const physics = c.name.startsWith('Under');
    if (physics && count > 20) {
      cells.push('–');
      continue;
    }
    const shared = new Animator(library, GRAPH), all = Array.from({ length: count }, (_, i) => c.make(i, shared));
    let tick = 0;
    const round = (): void => {
      for (const u of all) u(DT, tick);
      tick++;
    };
    const warm = Math.ceil(6000 / count), runs = Math.max(120, Math.ceil(12000 / count) >> (physics ? 3 : 0));
    for (let i = 0; i < warm; i++) round();
    const times: number[] = [];
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < runs; i++) round();
    const left = process.memoryUsage().heapUsed - before;
    for (let i = 0; i < runs; i++) {
      const t = performance.now();
      round();
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    cells.push(`${((times[times.length >> 1] / count) * 1000).toFixed(1)} µs`);
    if (count === 20) garbage = `${Math.max(0, Math.round(left / (runs * count)))} B`;
  }
  console.info(`| ${c.name} | ${cells.join(' | ')} | ${garbage} |`);
}
