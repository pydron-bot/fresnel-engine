/** The page's half of `fire-volume-counts.mjs`: one scene of volumetric fire, stepped, and what it took. */
import * as THREE from 'three/webgpu';
import { FireVolume } from '../src/experimental/fireVolume';
import { EffectsSystem } from '../src/index';
import { CurbsideFx } from '../examples/curbside-city/curbsideFx';
import { FIRE_VOLUME_PAGE } from '../examples/features/fire-volume/settings';

export interface Counts {
  voxels: number; endVoxels: number; solverBytes: number; endSolverBytes: number; sliceBytes: number; rays: number; steps: number;
  voxelSize: number; denied: number; deniedSteps: number; volumetric: number; blasts: number;
  /** How much of what is behind it the smoke hides, %, right at the face of a brick that has nothing beyond it: a cut edge. */
  edge: number; edgeAt: number;
  /** Square meters of what is behind it that the smoke hides, seen along z: the most, and the sum over the seconds. */
  hidden: number; hiddenSeconds: number; trace: (number | string)[][];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** `name`: page|city - near|30|80 - burn|blast|two. */
export async function count(name: string, width: number, height: number, fps: number, map = false, long = 0): Promise<Counts> {
  const [setup, far, what] = name.split('-');
  const out: Counts = { voxels: 0, endVoxels: 0, solverBytes: 0, endSolverBytes: 0, sliceBytes: 0, rays: 0, steps: 0, voxelSize: 0, denied: 0, deniedSteps: 0, volumetric: 0, blasts: 0, edge: 0, edgeAt: 0, hidden: 0, hiddenSeconds: 0, trace: [] };
  // Bricks the solver could not give a slot, from what it reads back after each step.
  const proto = (globalThis as unknown as { GPUBuffer: { prototype: { label: string; getMappedRange(a?: number, b?: number): ArrayBuffer } } }).GPUBuffer.prototype;
  const range = proto.getMappedRange;
  proto.getMappedRange = function (this: typeof proto, a?: number, b?: number) {
    const got = range.call(this, a, b);
    if (this.label === 'Activity readback') {
      const n = new Int32Array(got)[2]; // (Bricks with content, slots free, bricks denied.)
      out.denied += n;
      if (n) out.deniedSteps++;
    }
    return got;
  };
  // The rays are counted, not marched: at this picture's size they would take the software renderer minutes.
  const encoders = (globalThis as any).GPUCommandEncoder.prototype;
  const begin = encoders.beginComputePass;
  encoders.beginComputePass = function (what: { label?: string }) {
    const pass = begin.call(this, what);
    if (what?.label === 'Half-resolution volume march') pass.dispatchWorkgroups = () => {};
    return pass;
  };
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const renderer = new THREE.WebGPURenderer({ canvas });
  await renderer.init();
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 800);
  if (far === 'near') { camera.position.set(8.5, 4, 12); camera.lookAt(0, 1.6, 0); }
  else { camera.position.set(0, 3, Number(far)); camera.lookAt(0, 3, 0); }
  camera.updateMatrixWorld();

  const sun = new THREE.Vector3(0.4, 0.8, 0.3), white = new THREE.Color(1, 0.95, 0.9), sky = new THREE.Color(0.3, 0.4, 0.6);
  const dt = 1 / fps;
  let volume: FireVolume;
  let frame: () => void;
  let burn: () => void;
  let blast: (x: number) => void;
  let ready: () => boolean;
  if (setup === 'page') {
    const effects = new EffectsSystem({ tier: 'ultra' });
    volume = (await FireVolume.create({ renderer, lateLayer: effects, fallback: effects.fires, ...FIRE_VOLUME_PAGE }))!;
    volume.setLighting(sun, white, sky, 0);
    volume.setWind(2, 0.6);
    let lit = false;
    burn = () => { if (!lit) volume.start(0, 0.9, 0.7, { size: 1.9 }); lit = true; };
    blast = (x) => { if (volume.trigger(x, 0.4, 1, {}) > 0) out.blasts++; };
    ready = () => volume.canTrigger;
    frame = () => effects.update(dt, camera);
    frame(); // (Now it knows the camera.)
  } else {
    const fx = new CurbsideFx('ultra');
    if (!await fx.loadFireVolume(renderer, null, camera)) throw new Error('no volume in Curbside');
    volume = (fx as unknown as { volume: FireVolume }).volume;
    const trigger = volume.trigger.bind(volume);
    volume.trigger = (...a) => { const id = trigger(...a); if (id > 0) out.blasts++; return id; };
    const car = {};
    const step = () => fx.frame(dt, camera, sun, white, sky, 0, 2, 0.6, 0);
    step();
    burn = () => { fx.carFire(car, 0, 0, 0, { smoke: 20, smokeSize: 1, fire: 42, glow: 1, embers: 0 }, false, true, dt); fx.endCarFires(); };
    blast = (x) => fx.carExplosion(x, 0, 0, 0xffffff, 0);
    ready = () => volume.canTrigger;
    frame = step;
  }
  const inner = volume.sim as unknown as { fluid: { usedSlots: number; voxelSize: number }; surface: { sampling: { value: { x: number } }; lastSliceRectFraction: number } };
  const queue = (renderer.backend as unknown as { device: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device.queue;
  // Two blasts: the second as soon as the volume takes one, or where it does not, two seconds later as sprites.
  const seconds = long || (what === 'two' ? 8 : 4);
  let second = what === 'two';
  if (what !== 'burn') blast(0);
  for (let i = 1; i <= seconds * fps; i++) {
    if (what === 'burn') burn();
    if (second && i > fps && ready()) { blast(3); second = false; }
    frame();
    // The card is up to two steps behind what is asked of it.
    if (i % 2 === 0) await queue.onSubmittedWorkDone();
    const s = volume.stats();
    out.volumetric = Math.max(out.volumetric, s.volumetricFires);
    out.voxels = Math.max(out.voxels, s.activeVoxels);
    out.solverBytes = Math.max(out.solverBytes, s.estimatedMemoryBytes - s.sliceBytes);
    if (i % Math.round(fps / 2) === 0) {
      let now = ['0', '0'];
      if (volume.sim.hasActiveBricks) {
        volume.ensurePrewarmBindings(camera);
        await queue.onSubmittedWorkDone();
        const rays = Math.round(inner.surface.lastSliceRectFraction * Math.ceil(width / 2) * Math.ceil(height / 2));
        if (rays >= out.rays) { out.rays = rays; out.steps = inner.surface.sampling.value.x; }
        out.sliceBytes = Math.max(out.sliceBytes, volume.stats().sliceBytes);
        const smoke = await drawn(volume);
        if (smoke.edge > out.edge) { out.edge = smoke.edge; out.edgeAt = i / fps; }
        out.hidden = Math.max(out.hidden, smoke.hidden);
        out.hiddenSeconds += smoke.hidden / 2;
        now = [smoke.edge.toFixed(0), smoke.hidden.toFixed(1)];
        if (map) console.info(`counts ${name} ${(i / fps).toFixed(1)} s\n${smoke.map}`);
      }
      out.trace.push([(i / fps).toFixed(1), s.activeVoxels, out.denied, ...now]);
      console.info(`counts ${name} ${out.trace.at(-1)!.join(' ')}`);
    }
    if (s.activeVoxels) out.voxelSize = inner.fluid.voxelSize;
    out.endVoxels = s.activeVoxels;
    out.endSolverBytes = s.estimatedMemoryBytes - s.sliceBytes;
  }
  return out;
}

/**
 * The smoke as it is drawn. `edge`: on the faces of the bricks that have no neighbour there, the most a face hides over a
 * brick's depth, %. `hidden`: what it hides seen along z, m2. `map`: the same in tenths, a sign for two cells, from above
 * to the ground.
 */
async function drawn(volume: FireVolume): Promise<{ edge: number; hidden: number; map: string }> {
  const { fluid, surface } = volume.sim as any;
  const device = fluid.device;
  const smoke = surface.lighting.smoke;
  const texel = (globalThis as any).__made ? 4 : 2;
  const row = Math.ceil((smoke.width * texel) / 256) * 256;
  const ids = fluid.tiles.capacity * 64;
  const coordinates = fluid.directory.coordinates as ([number, number, number] | undefined)[];
  const read = (size: number) => device.createBuffer({ size, usage: 0x9 });
  const pixels = read(row * smoke.height * smoke.depthOrArrayLayers), pages = read(ids * 4);
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: smoke }, { buffer: pixels, bytesPerRow: row, rowsPerImage: smoke.height }, [smoke.width, smoke.height, smoke.depthOrArrayLayers]);
  encoder.copyBufferToBuffer(fluid.tiles.pages, 0, pages, 0, ids * 4);
  device.queue.submit([encoder.finish()]);
  await Promise.all([pixels.mapAsync(1), pages.mapAsync(1)]);
  const raw = pixels.getMappedRange();
  const f32 = texel === 4 ? new Float32Array(raw) : null, u16 = new Uint16Array(raw);
  const at = (x: number, y: number, z: number): number => {
    const i = ((z * smoke.height + y) * row) / texel + x;
    return f32 ? f32[i] : THREE.DataUtils.fromHalfFloat(u16[i]);
  };
  const page = new Int32Array(pages.getMappedRange());
  const bricks = new Map<string, number>();
  for (let id = 0; id < ids; id++) {
    const tile = coordinates[id >> 6];
    if (tile && page[id] >= 0) bricks.set([tile[0] * 4 + (id & 3), tile[1] * 4 + ((id >> 2) & 3), tile[2] * 4 + ((id >> 4) & 3)].join(), page[id]);
  }
  const side = fluid.smokeBrickCells, slot = side + 1;
  const thick = volume.sim.getOptions().smoke.density * side * fluid.voxelSize * fluid.smokeDivisor;
  let most = 0;
  const columns = new Map<string, number>();
  const cell = fluid.voxelSize * fluid.smokeDivisor;
  for (const [key, p] of bricks) {
    const b = key.split(',').map(Number);
    for (let x = 0; x < side; x++) for (let y = 0; y < side; y++) {
      let sum = 0;
      for (let z = 0; z < side; z++) sum += at((p & 255) * slot + x, ((p >> 8) & 255) * slot + y, (p >> 16) * slot + z);
      const column = `${b[0] * side + x},${b[1] * side + y}`;
      columns.set(column, (columns.get(column) ?? 0) + sum);
    }
    for (let axis = 0; axis < 3; axis++) for (const way of [-1, 1]) {
      const next = [...b];
      next[axis] += way;
      if (next[1] < 0 || bricks.has(next.join())) continue;
      let sum = 0;
      for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) {
        const c = [0, 0, 0];
        c[axis] = way > 0 ? side - 1 : 0;
        c[(axis + 1) % 3] = i;
        c[(axis + 2) % 3] = j;
        sum += at((p & 255) * slot + c[0], ((p >> 8) & 255) * slot + c[1], (p >> 16) * slot + c[2]);
      }
      most = Math.max(most, 1 - Math.exp((-sum / (side * side)) * thick));
    }
  }
  pixels.destroy();
  pages.destroy();
  const hides = (x: number, y: number) => 1 - Math.exp(-(columns.get(`${x},${y}`) ?? 0) * volume.sim.getOptions().smoke.density * cell);
  let hidden = 0;
  const lo = [Infinity, 0], hi = [-Infinity, -Infinity];
  for (const column of columns.keys()) {
    const [x, y] = column.split(',').map(Number);
    hidden += hides(x, y) * cell * cell;
    lo[0] = Math.min(lo[0], x);
    hi[0] = Math.max(hi[0], x);
    hi[1] = Math.max(hi[1], y);
  }
  const lines: string[] = [];
  for (let y = hi[1]; y >= 0; y -= 2) {
    let line = '';
    for (let x = lo[0]; x <= hi[0]; x += 2) line += ' 123456789'[Math.min(9, Math.floor(hides(x, y) * 10))];
    lines.push(`|${line}|`);
  }
  return { edge: most * 100, hidden, map: lines.join('\n') };
}
