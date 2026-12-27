/**
 * A flock worked out on the graphics chip (WebGPU): the same rules as on the page (`page.ts`), for a hundred thousand and
 * more. Each step sorts them into squares by counting (count, add up, put in order), has half of them look at their
 * neighbours, and moves all. Only where the thick of the flock is comes back to the page. In every square they stand in order of their number, so the
 * same flock comes of the same seed however the chip shares out the work.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { AFTER, ASKED, CELLS, chance, CROWD, firstPlaces, GROUND, LOOKS, MINDED, STEP, THINGS, THREATS, WINDS, type FlockRules, type FlockWorld } from './rules';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
// (Whole numbers and pointers go through these too, which their types leave out.)
const {
  abs, array, exp, atan, atomicAdd, atomicLoad, atomicStore, bool, clamp, cos, dot, float, floor, Fn, If, instanceIndex, int, length, Loop, max, min, mix,
  Return, select, sin, sqrt, storage, tan, uint, uniform, uniformArray, vec2, vec3, vec4,
} = TSL as N;
/** Squares added up in one go on the way to where each begins. */
const BLOCK = 256, BLOCKS = CELLS.all / BLOCK;

export class ChipFlock {
  /** x y z and how far it leans; its speed and its wave: read by the drawing as they are. */
  readonly placeBuffer: THREE.StorageInstancedBufferAttribute;
  readonly wayBuffer: THREE.StorageInstancedBufferAttribute;
  private readonly buffers: THREE.StorageBufferAttribute[] = [];
  private readonly nodes: N[];
  /** The thick of the flock and how it moves, two of four: for what is drawn beside it. */
  readonly middle: N;
  private readonly middleBuffer: THREE.StorageBufferAttribute;
  private readonly back = new THREE.ReadbackBuffer(16);
  private readonly ground: THREE.StorageBufferAttribute;
  private readonly perch: THREE.StorageBufferAttribute;
  private readonly u = {
    home: uniform(new THREE.Vector4()), call: uniform(new THREE.Vector4()), middle: uniform(new THREE.Vector4()), hunter: uniform(new THREE.Vector4()), time: uniform(0), settling: uniform(-1), flying: uniform(99), seats: uniform(0), odd: uniform(0, 'uint'),
  };
  private readonly threats = Array.from({ length: THREATS }, () => new THREE.Vector4());
  private readonly things = Array.from({ length: THINGS * 2 }, () => new THREE.Vector4());
  private steps = 0;

  constructor(readonly count: number, readonly rules: FlockRules, world: FlockWorld, seed = 1) {
    const q = rules, first = firstPlaces(count, q, world.home, seed), keep = <T extends THREE.StorageBufferAttribute>(b: T): T => { this.buffers.push(b); return b; };
    this.placeBuffer = new THREE.StorageInstancedBufferAttribute(first.place, 4);
    this.wayBuffer = new THREE.StorageInstancedBufferAttribute(first.way, 4);
    this.buffers.push(this.placeBuffer as never, this.wayBuffer as never);
    this.ground = keep(new THREE.StorageBufferAttribute(world.ground, 1));
    // One seat an animal at most; w: a number of its own.
    const perch = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) perch[i * 4 + 3] = chance(i, seed + 9);
    this.perch = keep(new THREE.StorageBufferAttribute(perch, 4));
    const ints = (n: number): THREE.StorageBufferAttribute => keep(new THREE.StorageBufferAttribute(new Uint32Array(n), 1));
    const fours = (): THREE.StorageBufferAttribute => keep(new THREE.StorageBufferAttribute(new Float32Array(count * 4), 4));
    const countsB = ints(CELLS.all), startsB = ints(CELLS.all + 1), blocksB = ints(BLOCKS), cellB = ints(count), orderB = ints(count), placesB = fours(), waysB = fours(), steerB = fours();
    (startsB.array as Uint32Array)[CELLS.all] = count;
    const read = (b: THREE.BufferAttribute, type: string): N => storage(b as never, type as never, b.count).toReadOnly();
    const write = (b: THREE.BufferAttribute, type: string): N => storage(b as never, type as never, b.count);
    const place = write(this.placeBuffer, 'vec4'), way = write(this.wayBuffer, 'vec4'), counts: N = storage(countsB, 'uint', CELLS.all).toAtomic();
    const starts = write(startsB, 'uint'), blocks = write(blocksB, 'uint'), cellOf = write(cellB, 'uint'), order = write(orderB, 'uint'), places = write(placesB, 'vec4'), ways = write(waysB, 'vec4'), steer = write(steerB, 'vec4');
    const placeR = read(this.placeBuffer, 'vec4'), wayR = read(this.wayBuffer, 'vec4'), startsR = read(startsB, 'uint'), placesR = read(placesB, 'vec4'), waysR = read(waysB, 'vec4'), steerR = read(steerB, 'vec4'), groundR = read(this.ground, 'float'), perchR = read(this.perch, 'vec4');
    const { u } = this, threats: N = uniformArray(this.threats as never, 'vec4'), things: N = uniformArray(this.things as never, 'vec4');

    /** The number of the square at whole coordinates. */
    const square = (c: N): N => uint(c.x.bitAnd(CELLS.x - 1).mul(CELLS.y).add(c.y.bitAnd(CELLS.y - 1)).mul(CELLS.z).add(c.z.bitAnd(CELLS.z - 1)));

    const clear = Fn(() => { atomicStore(counts.element(instanceIndex), uint(0)); })().compute(CELLS.all);
    const tally = Fn(() => {
      const c: N = square((floor(placeR.element(instanceIndex).xyz.div(q.cell)) as N).toIVec3().toVar()).toVar();
      cellOf.element(instanceIndex).assign(c);
      atomicAdd(counts.element(c), uint(1));
    })().compute(count);
    const add = Fn(() => {
      const sum: N = uint(0).toVar(), at: N = instanceIndex.mul(BLOCK).toVar();
      Loop({ start: uint(0), end: uint(BLOCK), type: 'uint', condition: '<' }, ({ i }: N) => { sum.addAssign(atomicLoad(counts.element(at.add(i)))); });
      blocks.element(instanceIndex).assign(sum);
    })().compute(BLOCKS);
    const total = Fn(() => {
      const sum: N = uint(0).toVar();
      Loop({ start: uint(0), end: uint(BLOCKS), type: 'uint', condition: '<' }, ({ i }: N) => {
        const n: N = blocks.element(i).toVar();
        blocks.element(i).assign(sum);
        sum.addAssign(n);
      });
    })().compute(1, [1]);
    const begin = Fn(() => {
      const sum: N = blocks.element(instanceIndex).toVar(), at: N = instanceIndex.mul(BLOCK).toVar();
      Loop({ start: uint(0), end: uint(BLOCK), type: 'uint', condition: '<' }, ({ i }: N) => {
        const c: N = at.add(i).toVar(), n: N = (atomicLoad(counts.element(c)) as N).toVar();
        starts.element(c).assign(sum);
        atomicStore(counts.element(c), sum);
        sum.addAssign(n);
      });
    })().compute(BLOCKS);
    const put = Fn(() => {
      const at: N = (atomicAdd(counts.element(cellOf.element(instanceIndex)), uint(1)) as N).toVar();
      order.element(at).assign(instanceIndex);
    })().compute(count);
    // Whoever came first stands first: put right by number, over ever smaller gaps, so that a crowd takes no longer than it must.
    const tidy = Fn(() => {
      const a: N = startsR.element(instanceIndex).toVar(), n: N = startsR.element(instanceIndex.add(1)).sub(a).toVar(), gap: N = n.div(2).toVar();
      Loop(gap.greaterThan(0), () => {
        Loop({ start: gap, end: n, type: 'uint', condition: '<' }, ({ i }: N) => {
          const own: N = order.element(a.add(i)).toVar(), at: N = i.toVar();
          // (`max`, not `select`: that is worked out before the loop, once.)
          Loop(at.greaterThanEqual(gap).and(order.element(a.add(max(at, gap).sub(gap))).greaterThan(own)), () => {
            order.element(a.add(at)).assign(order.element(a.add(at.sub(gap))));
            at.subAssign(gap);
          });
          order.element(a.add(at)).assign(own);
        });
        gap.divAssign(2);
      });
    })().compute(CELLS.all);
    const copy = Fn(() => {
      const i: N = order.element(instanceIndex).toVar();
      places.element(instanceIndex).assign(placeR.element(i));
      ways.element(instanceIndex).assign(wayR.element(i));
    })().compute(count);

    const middleB = keep(new THREE.StorageBufferAttribute(Float32Array.of(world.home.x, world.home.y, world.home.z, 0, 0, 0, 0, 0), 4)), middle: N = write(middleB, 'vec4'), middleR = read(middleB, 'vec4');
    this.middleBuffer = middleB;
    this.middle = middleR;
    const find = Fn(() => {
      const m: N = middle.element(0).xyz.toVar(), sum: N = vec4(0).toVar(), k: N = float(-1).div(u.home.w.mul(u.home.w).mul(1.21)).toVar();
      Loop({ start: uint(0), end: uint(ASKED), type: 'uint', condition: '<' }, ({ i }: N) => {
        const d: N = placeR.element(i.mul(uint(count)).div(ASKED)).xyz.sub(m).toVar(), w: N = exp(dot(d, d).mul(k)).add(1e-4).toVar();
        sum.addAssign(vec4(d.mul(w), w));
      });
      const by: N = sum.xyz.div(sum.w).mul(AFTER).toVar();
      middle.element(0).assign(vec4(m.add(by), 0));
      middle.element(1).assign(vec4(by.div(STEP), 0));
    })().compute(1, [1]);

    const K = (Math.PI * 2) / q.windLong, W = (Math.PI * 2) / q.windTime;
    const look = Fn(() => {
      const i: N = instanceIndex.mul(2).add(u.odd).toVar();
      If(i.greaterThanEqual(uint(count)), () => { Return(); });
      const p: N = placeR.element(i).xyz.toVar(), w: N = wayR.element(i).xyz.toVar(), v: N = length(w).toVar();
      If(v.lessThan(0.05), () => { steer.element(i).assign(vec4(0)); Return(); });
      const far: N = array('float', MINDED).toVar(), near: N = array('uint', MINDED).toVar(), n: N = int(0).toVar(), crowd: N = float(0).toVar(), from: N = vec3(0).toVar(), base: N = (floor(p.div(q.cell).sub(0.5)) as N).toIVec3().toVar();
      Loop({ start: int(0), end: int(8), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => {
        const c: N = square(base.add((vec3(k.bitAnd(1), k.shiftRight(1).bitAnd(1), k.shiftRight(2)) as N).toIVec3()).toVar()).toVar();
        const a: N = startsR.element(c).toVar(), m: N = startsR.element(c.add(1)).sub(a).toVar(), looks: N = min(m, uint(LOOKS)).toVar(), each: N = float(m).div(max(1, float(looks))).toVar();
        crowd.addAssign(float(m));
        Loop({ start: uint(0), end: looks, type: 'uint', condition: '<', name: 's' }, ({ s }: N) => {
          const j: N = a.add(select(m.greaterThan(LOOKS), i.add(s.mul(m).div(LOOKS)).mod(max(m, uint(1))), s)).toVar(), d: N = placesR.element(j).xyz.sub(p).toVar(), dd: N = dot(d, d).toVar();
          // (Squares repeat: one as far off as that is somebody else's neighbour.)
          const here: N = dd.lessThanEqual(9 * q.cell * q.cell).toVar();
          from.addAssign(select(here, d.mul(each), vec3(0)));
          If(here.and(dd.greaterThanEqual(1e-8)).and(n.lessThan(MINDED).or(dd.lessThan(far.element(MINDED - 1)))), () => {
            const at: N = min(n, int(MINDED - 1)).toVar();
            n.assign(min(n.add(1), int(MINDED)));
            Loop(at.greaterThan(0).and(far.element(max(at.sub(1), int(0))).greaterThan(dd)), () => {
              far.element(at).assign(far.element(at.sub(1)));
              near.element(at).assign(near.element(at.sub(1)));
              at.subAssign(1);
            });
            far.element(at).assign(dd);
            near.element(at).assign(j);
          });
        });
      });
      const apart: N = vec3(0).toVar(), along: N = vec3(0).toVar(), to: N = vec3(0).toVar(), edge: N = vec3(0).toVar(), rolling: N = float(0).toVar(), s: N = vec3(0).toVar();
      Loop({ start: int(0), end: n, type: 'int', condition: '<', name: 'g' }, ({ g }: N) => {
        const j: N = near.element(g).toVar(), r: N = sqrt(far.element(g)).toVar(), d: N = placesR.element(j).xyz.sub(p).toVar(), o: N = waysR.element(j).toVar();
        apart.subAssign(d.mul(max(0, float(1).sub(r.div(q.near))).div(r)));
        along.addAssign(o.xyz);
        to.addAssign(d);
        edge.addAssign(d.div(r));
        rolling.addAssign(select(o.w.greaterThan(0.5), 1, 0));
      });
      If(n.greaterThan(0), () => {
        const m: N = float(n).toVar();
        s.assign(apart.mul(float(q.apart * 2).div(m)).add(along.div(max(1e-3, length(along))).sub(w.div(v)).mul(q.align)).add(to.mul(length(edge).mul(q.gather / q.near).div(m.mul(m)))));
      });
      // In a crowd one sees only some of them: away from where most are, the more the tighter it is.
      s.subAssign(from.div(max(1, crowd)).mul(clamp(crowd.div(CROWD).sub(1), 0, 4).mul(q.apart / q.near)));
      // The winding of the whole.
      let flow: N = vec2(0);
      for (const [x, z, k, t, from, much] of WINDS) flow = flow.add(vec2(-z, x).mul(cos(p.x.mul(x).add(p.z.mul(z)).mul(K * k).add(u.time.mul(W * t)).add(from)).mul(much)));
      s.addAssign(vec3(flow.x, sin(p.x.mul(0.6).sub(p.z.mul(0.8)).mul(K * 1.7).add(u.time.mul(W * 1.4))).mul(0.4), flow.y).mul(q.speed).sub(w).mul(q.wind));
      const h: N = u.home.xyz.sub(p).toVar(), off: N = max(1e-3, length(h.xz)).toVar();
      s.xz.addAssign(h.xz.mul(clamp(off.div(u.home.w).sub(1).mul(1.5), 0, 1).mul(q.home).div(off)));
      s.y.addAssign(h.y.sub(clamp(h.y, -q.thick, q.thick)).mul(q.level));
      const m: N = middleR.element(0).xyz.sub(p).toVar(), astray: N = max(1e-3, length(m)).toVar();
      s.addAssign(m.mul(min(1, astray.div(u.home.w)).mul(q.together).div(astray)));
      // All of them alike: the whole flock back over the roost.
      const back: N = u.home.xz.sub(middleR.element(0).xz).toVar();
      s.xz.addAssign(back.mul(float(q.centre).div(max(u.home.w, length(back)))));
      const c: N = u.call.xyz.sub(p).toVar();
      s.addAssign(c.mul(u.call.w.div(max(q.near * 4, length(c)))));
      const own: N = perchR.element(i).w.toVar(), t: N = u.time.mul(own.add(0.6)).add(own.mul(100)).toVar();
      s.addAssign(vec3(sin(t.mul(1.9)), sin(t.mul(1.3).add(2)).mul(0.5), cos(t.mul(1.7).add(1))).mul(q.whim));
      steer.element(i).assign(vec4(s, rolling));
    })().compute(Math.ceil(count / 2));

    const groundAt = (x: N, z: N): N => {
      const g: N = clamp(vec2(x, z).sub(u.middle.xy).div(u.middle.z).add(GROUND / 2), 0, GROUND - 1.001).toVar(), at: N = floor(g).toVar(), f: N = g.sub(at).toVar(), o: N = uint(at.y).mul(GROUND).add(uint(at.x)).toVar();
      return mix(mix(groundR.element(o), groundR.element(o.add(1)), f.x), mix(groundR.element(o.add(GROUND)), groundR.element(o.add(GROUND + 1)), f.x), f.y);
    };
    const dt = STEP;
    const move = Fn(() => {
      const was: N = place.element(instanceIndex).toVar(), w4: N = way.element(instanceIndex).toVar(), made: N = steerR.element(instanceIndex).toVar(), seat4: N = perchR.element(instanceIndex).toVar();
      const p: N = was.xyz.toVar(), w: N = w4.xyz.toVar(), wave: N = w4.w.toVar(), lean: N = was.w.toVar(), v: N = length(w).toVar(), a: N = made.xyz.toVar(), own: N = seat4.w, fright: N = float(0).toVar(), still: N = bool(false).toVar();
      const flee = (e: N): void => {
        const d: N = p.sub(e.xyz).toVar(), r: N = max(1e-3, length(d)).toVar(), near: N = float(1).sub(r.div(max(1e-3, e.w))).toVar();
        If(e.w.greaterThan(0).and(near.greaterThan(0)), () => {
          const f: N = near.mul(sqrt(near)).toVar();
          a.addAssign(d.mul(f.mul(q.flee).div(r)));
          fright.assign(max(fright, f));
        });
      };
      flee(vec4(middleR.element(0).xyz.add(u.hunter.xyz), u.hunter.w).toVar());
      Loop({ start: int(0), end: int(THREATS), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => { flee(threats.element(k).toVar()); });
      const scared: N = fright.mul(5).add(1).toVar();
      If(v.lessThan(0.05), () => {
        // Sitting. Up again when told to, one after the other, or at once from a fright.
        If(fright.greaterThan(0.05).or(u.settling.lessThan(0).and(u.flying.greaterThan(own.mul(1.5)))), () => {
          w.assign(vec3(cos(own.mul(40)).mul(0.6), 0.5, sin(own.mul(40)).mul(0.6)).mul(q.slowest));
        }).Else(() => { still.assign(true); wave.assign(0); lean.assign(0); });
      }).ElseIf(float(instanceIndex).lessThan(u.seats).and(u.settling.greaterThan(own.mul(14))).and(fright.equal(0)), () => {
        // Down to its place: slower the nearer it is.
        const d: N = seat4.xyz.sub(p).toVar(), r: N = length(d).toVar();
        If(r.lessThan(q.near * 0.12), () => {
          p.assign(seat4.xyz);
          w.assign(vec3(w.x, 0, w.z).mul(float(0.01).div(max(1e-3, length(w.xz)))));
          still.assign(true); wave.assign(0); lean.assign(0);
        }).Else(() => {
          const k = Math.min(1, dt * 2.5);
          w.addAssign(d.mul(min(q.speed, r.mul(0.9).add(0.8)).div(r)).sub(w).mul(k));
          // (Turning round on the spot it all but stands still, and would be taken for one that sits, in the air.)
          If(length(w).lessThan(0.5), () => { w.assign(d.mul(float(0.5).div(r))); });
          lean.mulAssign(1 - k);
          If(wave.greaterThan(0), () => { wave.assign(-1); });
        });
      }).Else(() => {
        const f: N = w.div(v).toVar(), low: N = groundAt(p.x, p.z).add(q.clear).toVar(), high: N = u.middle.w.sub(q.clear).toVar(), hard = (8 * q.rise) / q.clear;
        If(p.y.lessThan(low), () => { a.y.addAssign(low.sub(p.y).mul(hard).add(max(0, w.y.negate()).mul(3))); });
        If(p.y.greaterThan(high), () => { a.y.subAssign(p.y.sub(high).mul(hard).add(max(0, w.y).mul(3))); });
        Loop({ start: int(0), end: int(THINGS), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => {
          const e: N = things.element(k.mul(2)).toVar(), top: N = things.element(k.mul(2).add(1)).x.toVar(), d: N = p.xz.sub(e.xy).toVar(), r: N = max(1e-3, length(d)).toVar(), off: N = r.sub(e.z).toVar(), reach = q.clear * 2;
          If(e.z.greaterThan(0).and(off.lessThanEqual(reach)).and(p.y.greaterThanEqual(e.w.sub(q.clear))).and(p.y.lessThanEqual(top.add(q.clear))), () => {
            // Close to it nobody flies on towards it.
            const into: N = dot(w.xz, d).div(r).toVar();
            If(into.lessThan(0).and(off.lessThan(q.clear * 0.5)), () => { w.xz.subAssign(d.mul(into.div(r))); });
            a.xz.addAssign(d.mul(float(1).sub(off.div(reach)).mul(q.turn * 2.5).div(r)));
            a.y.addAssign(select(p.y.greaterThan(e.w.add(top).mul(0.5)), q.rise, 0));
          });
        });
        If(wave.greaterThan(0), () => {
          wave.subAssign(dt / q.waveTime);
          If(wave.lessThanEqual(0), () => { wave.assign(-1); });
        }).ElseIf(wave.lessThan(0), () => { wave.assign(min(0, wave.add(dt / q.waveRest))); });
        If(wave.equal(0).and(made.w.greaterThan(0.5).or(fright.greaterThan(0.2))), () => { wave.assign(1); });
        // A bird turns by leaning: what it wants sideways it gets as far as it has rolled over.
        const flat: N = max(1e-3, length(f.xz)).toVar(), right: N = vec3(f.z.negate(), 0, f.x).div(flat).toVar(), most: N = scared.mul(q.turn).toVar();
        const side: N = clamp(dot(a, right), most.negate(), most).toVar(), along: N = clamp(dot(a, f), -q.turn * 0.3, q.turn * 0.3).toVar(), up: N = clamp(a.y, scared.mul(-q.rise), scared.mul(q.rise)).toVar();
        lean.addAssign(atan(side.div(q.weight)).sub(lean).mul(min(1, scared.mul(dt * q.roll))));
        const got: N = tan(lean).mul(q.weight).toVar();
        w.addAssign(vec3(right.x.mul(got).add(f.x.mul(along)), up, right.z.mul(got).add(f.z.mul(along))).mul(dt));
        const now: N = max(1e-3, length(w)).toVar(), next: N = clamp(now.add(fright.add(1).mul(q.speed).sub(now).mul(Math.min(1, dt * 1.5))), q.slowest, q.fastest).toVar();
        w.y.mulAssign(min(1, scared.mul(q.steep).mul(length(w.xz)).div(max(1e-3, abs(w.y)))));
        w.mulAssign(next.div(max(1e-3, length(w))));
      });
      way.element(instanceIndex).assign(vec4(w, wave));
      place.element(instanceIndex).assign(vec4(select(still, p, p.add(w.mul(dt))), lean));
    })().compute(count);
    this.nodes = [clear, tally, add, total, begin, put, tidy, copy, find, look, move];
    this.seat(world);
  }

  /** The places to sit have changed. */
  seat(world: FlockWorld): void {
    const a = this.perch.array as Float32Array, n = Math.min(this.count, world.perches.length / 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[i * 4 + k] = world.perches[i * 3 + k];
    this.u.seats.value = n;
    this.perch.needsUpdate = true;
  }
  /** The ground has changed. */
  grounded(): void { this.ground.needsUpdate = true; }

  /** {@link STEP} seconds on. */
  step(renderer: THREE.WebGPURenderer, world: FlockWorld): void {
    const { u, threats, things } = this, { home, call, middle, hunter } = world;
    u.hunter.value.set(hunter.x, hunter.y, hunter.z, hunter.r);
    u.home.value.set(home.x, home.y, home.z, home.r);
    u.call.value.set(call.x, call.y, call.z, Math.max(0, call.pull));
    u.middle.value.set(middle.x, middle.z, middle.wide, world.roof);
    u.time.value = world.time;
    u.settling.value = world.settling;
    u.flying.value = world.flying;
    u.odd.value = this.steps++ & 1;
    for (let k = 0; k < THREATS; k++) threats[k].fromArray(world.threats, k * 4);
    for (let k = 0; k < THINGS * 2; k++) things[k].fromArray(world.things, k * 4);
    renderer.compute(this.nodes);
  }

  /** Where the thick of the flock is, once the chip has got there; false if it was let go or lost meanwhile. */
  async where(renderer: THREE.WebGPURenderer, to: THREE.Vector3): Promise<boolean> {
    try {
      const { buffer } = (await renderer.getArrayBufferAsync(this.middleBuffer, this.back, 0, 16)) as THREE.ReadbackBuffer;
      if (!buffer) return false;
      to.fromArray(new Float32Array(buffer));
      this.back.release();
      return true;
    } catch { return false; }
  }

  dispose(renderer: THREE.WebGPURenderer): void {
    this.back.dispose();
    for (const n of this.nodes) n.dispose();
    // (three frees a buffer with the geometry it is drawn with; those only compute reads are ours to free.)
    const { _attributes: kept } = renderer as unknown as { _attributes?: { delete(b: object): unknown } };
    for (const b of this.buffers) kept?.delete(b);
  }
}
