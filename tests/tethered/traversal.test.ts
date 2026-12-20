import { describe, expect, it } from 'vitest';
import { animateFrame, traversalWeight } from '../../examples/tethered/src/client/frameanim.ts';
import { buildFrame } from '../../examples/tethered/src/client/models.ts';
import { TouchState } from '../../examples/tethered/src/client/touchState.ts';
import { nightfall } from '../../examples/tethered/src/sim/map.ts';
import { box, type Box } from '../../examples/tethered/src/sim/math.ts';
import { bodyBox, Collider, CROUCH_HEIGHT, HEIGHT } from '../../examples/tethered/src/sim/physics.ts';
import { Practice } from '../../examples/tethered/src/sim/practice.ts';
import { planTraversal } from '../../examples/tethered/src/sim/traversal.ts';
import { idleInput, TICK, World, type Input } from '../../examples/tethered/src/sim/world.ts';
import { flatMap } from './flatmap.ts';

function withCover(...blocks: Box[]) {
  const w = new World(flatMap(...blocks), { seed: 17 });
  const p = w.addPlayer('pilot', 0, false);
  p.pos = { x: 0, y: 0, z: 0 };
  function tick(keys: Partial<Input> = {}, n = 1) {
    for (let i = 0; i < n; i++) {
      w.step([{ ...idleInput(), mz: 1, ...keys }]);
      expect(w.col.overlaps(bodyBox(p.pos, p.height))).toBeNull();
    }
  }
  return { p, w, tick };
}
const hurdle = box(-3, 0, -2, 3, 1.2, -1);
const tall = box(-3, 0, -5, 3, 2.2, -1);

describe('TETHER cover movement', () => {
  it('previews then vaults over low cover, preserving movement and ordinary jump release rules', () => {
    const { p, tick } = withCover(hurdle);
    tick();
    expect(p.traversalHint).toBe('vault');
    tick({ jump: true });
    expect(p.traversal?.kind).toBe('vault');
    expect(p.onGround).toBe(false);
    const end = p.traversal!.to;
    let y = 0;
    for (let i = 0; i < 55 && p.traversal; i++) {
      tick({ jump: true });
      y = Math.max(y, p.pos.y);
    }
    expect(y).toBeCloseTo(1.2);
    expect(p.pos).toEqual(end);
    expect(p.pos.z).toBeLessThan(-2.4);
    expect(p.onGround).toBe(true);
    expect(p.vel.z).toBeLessThan(-6);
    tick({ jump: true }, 5);
    expect(p.onGround).toBe(true);
  });
  it('can vault a narrow rail even when pressed right up against it', () => {
    const { p, tick } = withCover(box(-2, 0, -0.57, 2, 1, -0.4));
    tick({ jump: true });
    expect(p.traversal?.kind).toBe('vault');
    tick({}, 40);
    expect(p.pos.z).toBeLessThan(-1);
    expect(p.onGround).toBe(true);
  });
  it('mantles tall or deep cover and finishes supported even after releasing the stick', () => {
    for (const obstacle of [tall, box(-3, 0, -7, 3, 0.8, -1)]) {
      const { p, tick } = withCover(obstacle);
      tick({ jump: true });
      expect(p.traversal?.kind).toBe('mantle');
      tick({ mz: 0 }, 55);
      expect(p.pos.y).toBeCloseTo(obstacle.max.y);
      expect(p.onGround).toBe(true);
      expect(p.traversal).toBeNull();
    }
  });
  it('uses the regular jump where the lift is obstructed, too high, or lacks forward intent', () => {
    for (const { blocks, mz } of [
      { blocks: [hurdle, box(-4, 2.2, -6, 4, 3, 3)], mz: 1 },
      { blocks: [box(-2, 0, -2, 2, 2.6, -1)], mz: 1 },
      { blocks: [hurdle], mz: 0 },
      { blocks: [hurdle], mz: -1 },
    ]) {
      const { p, tick } = withCover(...blocks);
      tick({ mz, jump: true });
      expect(p.traversal).toBeNull();
      expect(p.vel.y).toBeGreaterThan(0);
    }
  });
  it('does not vault into a void or through an enemy shield, and aborts on a closing gate', () => {
    const { p, w, tick } = withCover(hurdle);
    const gate = { ...box(-4, 0, -0.8, 4, 4, -0.68), kind: 'wall' as const, team: -1, closed: true, pass: 1 };
    w.col.gates.push(gate);
    tick();
    expect(p.traversalHint).toBeNull();
    gate.closed = false;
    tick({ jump: true });
    expect(p.traversal?.kind).toBe('vault');
    gate.closed = true;
    tick({}, 30);
    expect(p.traversal).toBeNull();
    expect(p.pos.z).toBeGreaterThan(-0.68);
    const m = flatMap(hurdle);
    m.boxes[0].min.z = -2;
    const plan = planTraversal(new Collider(m), { x: 0, y: 0, z: 0 }, 0, -1);
    expect(plan?.kind).not.toBe('vault');
  });
  it('survives a canceled climb and returns a clean frame at respawn', () => {
    const { w, p, tick } = withCover(tall);
    tick({ jump: true });
    expect(p.traversal).toBeTruthy();
    w.devKill(p);
    expect(p.traversal).toBeNull();
    p.respawnAt = w.time;
    tick();
    expect(p.alive).toBe(true);
    expect(p.traversalHint).toBeNull();
    expect(p.slideCd).toBe(0);
  });
  it('registers a short touchscreen slide, prevents repeated boosts and allows jump cancel', () => {
    const { tick, p, w } = withCover();
    tick({}, 20);
    const state = new TouchState();
    state.begin(1, 'crouch', 0, 0);
    state.end(1);
    const tap = idleInput();
    state.sample(tap, () => {});
    w.step([tap]);
    tick({}, 8);
    expect(p.slideT).toBeGreaterThan(0);
    expect(p.height).toBe(CROUCH_HEIGHT);
    const before = p.slideT;
    tick({ crouch: true });
    expect(p.slideT).toBeLessThan(before);
    tick({ jump: true });
    expect(p.slideT).toBe(0);
    expect(p.onGround).toBe(false);
    tick();
    expect(p.height).toBe(HEIGHT);
  });
  it('finishes the timed course via the rail, hatch and three crate tiers with real inputs', () => {
    const range = new Practice({ settings: { drill: 'course' }, seed: 22 });
    const p = range.me;
    const moves: string[] = [];
    let slide = false;
    for (let i = 0; i < 1000 && range.course.phase !== 'done'; i++) {
      const jump = !!p.traversalHint || (p.pos.z < -17.5 && p.pos.z > -18);
      if (p.traversalHint) moves.push(p.traversalHint);
      const crouch: boolean = !slide && p.pos.z < 17.55;
      slide ||= crouch;
      range.step({ ...idleInput(), mz: 1, jump, crouch });
      expect(range.world.col.overlaps(bodyBox(p.pos, p.height))).toBeNull();
    }
    expect(moves).toEqual(['vault', 'mantle', 'mantle', 'mantle']);
    expect(range.course.phase).toBe('done');
    expect(range.course.next).toBe(3);
    expect(range.course.best).toBeCloseTo(781 / 60);
  });
  it('plays Nightfall cover identically on both peers', () => {
    const sim = () => {
      const w = new World(nightfall(), { seed: 37 });
      const p = w.addPlayer('pilot', 0, false);
      p.pos = { x: 7.5, y: 0, z: 8 };
      const trace = [];
      for (let i = 0; i < 43; i++) {
        w.step([{ ...idleInput(), mz: 1, jump: i === 0 }]);
        trace.push({ ...p.pos, move: p.traversal?.kind });
      }
      return trace;
    };
    const path = sim();
    expect(path[0].move).toBe('vault');
    expect(path.at(-1)?.z).toBeLessThan(4.6);
    expect(path).toEqual(sim());
  });
  it('blends reach, chest and leg layers through the mantle', () => {
    const { p, tick } = withCover(tall);
    tick({ jump: true });
    const motion = p.traversal!;
    expect(traversalWeight({ ...motion, elapsed: 0 })).toBe(0);
    expect(traversalWeight({ ...motion, elapsed: motion.duration })).toBe(0);
    const frame = buildFrame(0),
      jump = buildFrame(0);
    const air = { vel: p.vel, yaw: 0, pitch: 0, onGround: false, crouch: 0, sliding: false, lunging: false };
    animateFrame(frame, { ...air, traversal: { ...motion, elapsed: motion.duration * 0.4 } }, TICK);
    animateFrame(jump, air, TICK);
    expect(frame.chest.rotation.x).toBeLessThan(jump.chest.rotation.x);
    expect(frame.hipL.rotation.x).toBeGreaterThan(jump.hipL.rotation.x);
    expect(frame.armL.rotation.x).toBeGreaterThan(jump.armL.rotation.x);
  });
});
