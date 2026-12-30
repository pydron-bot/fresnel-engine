/** Take hold of time: a physics world that goes back to the bit, and what a minute of a crash takes. */
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createPhysicsWorld, Rewind, StateTape, type PhysicsWorld } from '../src/experimental';

const yard = (boxes = 40): { world: PhysicsWorld; ids: number[] } => {
  const world = createPhysicsWorld(), ids: number[] = [];
  world.addBody({ kind: 'static', shape: { kind: 'box', size: [80, 1, 80] }, position: [0, -0.5, 0] });
  for (let i = 0; i < boxes; i++) ids.push(world.addBody({ shape: { kind: 'box', size: [1, 0.5, 0.5] }, position: [(i % 8) * 1.02 - 4, 0.25 + Math.floor(i / 8) * 0.5, 0], tag: `brick ${i}` }));
  ids.push(world.addBody({ shape: { kind: 'box', size: [1.8, 1.2, 4] }, mass: 1300, position: [0, 0.65, 14], velocity: [0, 0, -18], hitImpulse: 500 }));
  return { world, ids };
};
const bytesOf = (w: PhysicsWorld): string => Buffer.from(w.snapshot().state.subarray(16)).toString('base64');
const where = (w: PhysicsWorld, id: number): Vector3 => { const p = new Vector3(); w.pose(id, p, new Quaternion()); return p; };

describe('the tape of states', () => {
  it('gives back every state to the bit, also when records grow and shrink', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647, tape = new StateTape({ whole: 7 }), kept: Uint8Array[] = [];
    const state = (): Uint8Array => {
      const records = Array.from({ length: 4 + Math.floor(random() * 3) }, () => { const n = Math.floor(random() * 40), a = new Float64Array(n + 1); new Uint32Array(a.buffer).set([0, n]); for (let i = 1; i <= n; i++) a[i] = random() < 0.5 ? 1 : random(); return new Uint8Array(a.buffer); });
      const out = new Uint8Array(records.reduce((s, r) => s + r.length, 0));
      records.reduce((at, r) => (out.set(r, at), at + r.length), 0);
      return out;
    };
    for (let i = 0; i < 60; i++) { const s = state(); kept.push(s.slice()); tape.push(s); }
    for (const at of [0, 59, 30, 31, 29, 6, 7, 8, 58, 1]) expect(Buffer.compare(tape.get(at), kept[at]), `${at}`).toBe(0);
    tape.cut(25);
    expect(tape.end).toBe(26);
    expect(() => tape.get(26)).toThrow(RangeError);
    tape.push(kept[40].slice());
    expect(Buffer.compare(tape.get(26), kept[40])).toBe(0);
    expect(Buffer.compare(tape.get(25), kept[25])).toBe(0);
  });

  it('keeps within its budget by forgetting the oldest', () => {
    const tape = new StateTape({ whole: 5, budget: 4000 });
    for (let i = 0; i < 100; i++) { const a = new Float64Array(21).map(() => Math.sin(i * 7.3)); new Uint32Array(a.buffer).set([0, 20]); tape.push(new Uint8Array(a.buffer)); expect(tape.bytes).toBeLessThanOrEqual(4000); }
    expect(tape.first).toBeGreaterThan(60);
    expect(tape.end).toBe(100);
    expect(() => tape.get(0)).toThrow(RangeError);
  });
});

describe('Rewind', () => {
  it('goes back to any moment, and from there everything happens again to the bit', () => {
    const { world } = yard(), rewind = new Rewind(world), was: string[] = [bytesOf(world)];
    for (let i = 0; i < 240; i++) { rewind.update(1 / 60); was[world.tick] = bytesOf(world); }
    const end = world.tick, step = world.fixedStep;
    rewind.hold();
    for (const tick of [200, 40, 41, 120, 3, end]) { rewind.show((tick - 0.5) * step); expect(world.tick).toBe(tick); expect(bytesOf(world), `tick ${tick}`).toBe(was[tick]); }
    rewind.show(59.5 * step);
    rewind.go();
    expect(rewind.last).toBeCloseTo(60 * step, 9);
    while (world.tick < end) world.advance();
    expect(bytesOf(world)).toBe(was[end]);
    expect(rewind.last).toBeCloseTo(end * step, 9);
    rewind.dispose();
  });

  it('shows the world between two ticks, without a jump on holding or on playing on', () => {
    const { world, ids } = yard(), rewind = new Rewind(world), car = ids[ids.length - 1];
    let last = where(world, car).z;
    const next = (most: number): void => { const z = where(world, car).z; expect(Math.abs(z - last)).toBeLessThanOrEqual(most); last = z; };
    for (let i = 0; i < 40; i++) { rewind.update(0.011); next(18 * 0.0111); }
    rewind.hold();
    next(1e-6);
    // Slowly back and on again: evenly, never standing still for a tick.
    rewind.rate = -0.1;
    for (let i = 0; i < 60; i++) { const z = last; rewind.update(0.011); next(18 * 0.00115); expect(last).toBeGreaterThan(z); }
    rewind.go(0.1);
    next(1e-6);
    for (let i = 0; i < 60; i++) { const z = last; rewind.update(0.011); next(18 * 0.00115); expect(last).toBeLessThan(z); }
    rewind.dispose();
  });

  it('takes the game with it, forgets what has not happened, and brings back what was removed', () => {
    let health = 100, clock = 0;
    const { world, ids } = yard(8), rewind = new Rewind<string>(world, { parts: [{ save: () => [health], load: ([h]) => { health = h; } }, { save: () => [clock, 1, 2], load: (n) => { clock = n[0]; } }] });
    world.on('hit', () => { health -= 10; rewind.mark('hit'); });
    const was = [100];
    for (let i = 0; i < 90; i++) { clock++; rewind.update(1 / 60); was[world.tick] = health; if (i === 60) world.removeBody(ids[0]); }
    expect(health).toBeLessThan(100);
    expect(rewind.marks.length).toBeGreaterThan(0);
    expect(world.hasBody(ids[0])).toBe(false);
    rewind.show(0.2);
    expect([health, world.hasBody(ids[0])]).toEqual([was[world.tick], true]);
    expect(health).toBeGreaterThan(was[was.length - 1]);
    expect(clock).toBe(world.tick);
    const marks = rewind.marks.length;
    rewind.go();
    expect(rewind.marks.length).toBeLessThan(marks);
    expect(rewind.marks.every((m) => m.time <= world.time + 1e-9)).toBe(true);
    rewind.dispose();
  });

  it('keeps a minute of a crash well within 60 MB', () => {
    const { world } = yard(60), rewind = new Rewind(world);
    for (let i = 0; i < 3600; i++) rewind.update(1 / 60);
    console.log(`a minute: ${(rewind.bytes / 1e6).toFixed(1)} MB, a tick ${rewind.cost.toFixed(2)} ms, a state ${(world.snapshot().state.length / 1024).toFixed(0)} KB`);
    expect(rewind.first).toBeLessThan(1);
    expect(rewind.bytes).toBeLessThan(60e6);
    rewind.dispose();
  });
});
