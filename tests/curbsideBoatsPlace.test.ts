import { type InstancedMesh, Frustum, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CurbsideBoats } from '../examples/curbside-city/curbsideBoats';
import { SHARK_WATERS } from '../examples/curbside-city/wildlifeProfile';
import type { Boat, BoatKind } from '../examples/curbside-city/boats';
import { WantedDirector } from '../examples/curbside-city/police';
import { watersOf } from './helpers/curbsideWaters';

function place(id: string, saved?: unknown, thrown?: (b: Boat, vx: number, vy: number, vz: number) => void, scene = new Scene(), hit?: (speed: number) => void): CurbsideBoats {
  return new CurbsideBoats({ scene, harbour: watersOf(id).harbour, saved, traffic: 2, range: 400, shadows: false, thrown, events: { hit: (_, v) => hit?.(v) }, record: { bestRace: () => undefined, rescued: () => false } });
}

describe('boats that belong to a place', () => {
  it('a place built ahead takes up what was saved since, and two places know nothing of each other', () => {
    const here = place('lowkey'), ahead = place('palmera'), behind = place('lowkey'), before = ahead.save();
    const b = here.fleet.boats[0];
    here.board(b);
    b.hull.place(here.race!.start.x, 0, here.race!.start.z, 1);
    const saved = JSON.parse(JSON.stringify(here.save()));
    // Built before that, entered after it.
    expect(behind.save()).not.toEqual(saved);
    behind.resume(saved);
    expect(behind.save()).toEqual(saved);
    expect(behind.fleet.boats.length).toBe(here.fleet.boats.length);
    expect(ahead.save()).toEqual(before);
    // The traffic isn't saved, and its boats never take the number of one that is.
    expect(new Set(behind.fleet.boats.map((x) => x.id)).size).toBe(behind.fleet.boats.length);
  });

  it('entering again while at a helm or chased leaves nobody aboard and no launch behind', () => {
    const p = place('lowkey'), count = p.fleet.boats.length;
    p.board(p.fleet.boats[1]);
    const h = p.aboard!.hull.position;
    p.pursue(1 / 60, { x: h.x, z: h.z, speed: 0 }, true);
    expect(p.fleet.boats.length).toBe(count + 1);
    p.resume(p.save());
    expect(p.aboard).toBeNull();
    expect(p.fleet.boats.length).toBeLessThanOrEqual(count);
  });

  it('the launch comes alongside somebody who drifts, and has them; it gives up when they aren’t wanted', () => {
    const p = place('lowkey'), b = p.fleet.boats[0];
    p.board(b);
    b.hull.place(p.race!.start.x, 0, p.race!.start.z, 0);
    let caught = -1;
    for (let i = 0; i < 60 * 90 && caught < 0; i++) {
      const at = b.hull.position;
      if (p.pursue(1 / 60, { x: at.x, z: at.z, speed: Math.hypot(b.hull.velocity.x, b.hull.velocity.z) }, true)) caught = i / 60;
      p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    }
    expect(caught).toBeGreaterThan(3);
    const n = p.fleet.boats.length;
    for (let i = 0; i < 60; i++) p.pursue(1 / 60, null, false);
    expect(p.fleet.boats.length).toBe(n - 1);
  });

  it('the launch doesn’t vanish before the eyes of somebody who climbs ashore: it sails away, and goes when it is far', () => {
    const p = place('lowkey'), at = p.race!.start, who = { x: at.x, z: at.z, speed: 8 };
    for (let i = 0; i < 60 * 20; i++) {
      p.pursue(1 / 60, who, true);
      p.step(1 / 60);
    }
    const launch = p.fleet.boats[p.fleet.boats.length - 1], away = () => Math.hypot(launch.hull.position.x - at.x, launch.hull.position.z - at.z), near = away();
    expect(launch.kind).toBe('police');
    expect(near).toBeLessThan(200);
    let seconds = 0;
    for (; seconds < 240 && p.fleet.boats.includes(launch); seconds += 1 / 60) {
      p.pursue(1 / 60, who, false);
      p.step(1 / 60);
    }
    expect(seconds).toBeGreaterThan(5);
    expect(away()).toBeGreaterThan(near + 100);
  });

  it('a boat that sank lies at its berth again another day, and strays don’t pile up', () => {
    const p = place('lowkey'), kinds = (c: CurbsideBoats) => (JSON.parse(JSON.stringify(c.save())) as { kind: string }[]).map((b) => b.kind).sort(), all = kinds(p), lost = p.fleet.boats.findIndex((b) => b.kind === 'jetski');
    p.fleet.boats.splice(lost, 1);
    expect(kinds(p)).not.toEqual(all);
    expect(kinds(place('lowkey', p.save()))).toEqual(all);
    const at = p.race!.start;
    for (let i = 0; i < 6; i++) p.fleet.add('fishing', at.x + i * 25, at.z, 0);
    const own = all.filter((k) => k === 'fishing').length;
    expect(kinds(place('lowkey', p.save())).filter((k) => k === 'fishing').length).toBeLessThanOrEqual(own + 1);
  });

  it('a boat on fire is seen to burn, one that is hurt smokes, and a whole one does neither', () => {
    const p = place('lowkey'), at = p.race!.start, b = p.fleet.add('speedboat', at.x, at.z, 0), eye = new Vector3(at.x, 4, at.z - 20);
    const puffs = () => {
      let smoke = 0, flames = 0;
      const spray = { emit: (o: { rgb?: { r: number; b: number } }) => void (o.rgb!.r > 0.9 && o.rgb!.b < 0.2 ? flames++ : smoke++) };
      for (let i = 0; i < 120; i++) p.draw(1 / 20, eye, 0, spray);
      return { smoke, flames };
    };
    expect(puffs()).toEqual({ smoke: 0, flames: 0 });
    b.health = b.spec.health * 0.2;
    const hurt = puffs();
    expect(hurt.smoke).toBeGreaterThan(10);
    expect(hurt.flames).toBe(0);
    b.burning = 1;
    expect(puffs().flames).toBeGreaterThan(50);
  });
});

it('the shark leaves whoever is beside a boat alone, and is no quicker for somebody far out', () => {
  const p = place('lowkey'), at = { x: p.race!.start.x + 80, z: p.race!.start.z };
  const alone = p.sharkSees(at.x, at.z, 400);
  expect(alone).toBeGreaterThan(SHARK_WATERS);
  expect(alone).toBeLessThan(SHARK_WATERS + 20);
  expect(p.sharkSees(at.x, at.z, 10)).toBe(10);
  const b = p.fleet.add('speedboat', at.x + 8, at.z, 0);
  expect(p.sharkSees(at.x, at.z, 400)).toBe(0);
  b.sinking = 0;
  expect(p.sharkSees(at.x, at.z, 400)).toBe(alone);
});

it('draws no boat behind the camera, and those before it', () => {
  const scene = new Scene(), p = place('lowkey', undefined, undefined, scene), at = p.race!.start, camera = new PerspectiveCamera(60, 2, 0.1, 500);
  p.fleet.add('jetski', at.x + 60, at.z, 0);
  const drawn = (x: number) => {
    camera.position.set(at.x, 3, at.z);
    camera.lookAt(at.x + x, 3, at.z);
    camera.updateMatrixWorld();
    p.draw(1 / 60, camera.position, 0, null, new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)));
    const mesh = scene.getObjectByName('curbside-boats-jetski') as InstancedMesh, m = new Matrix4();
    return mesh.visible && Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, m), new Vector3().setFromMatrixPosition(m))).some((v) => Math.abs(v.x - at.x - 60) < 2);
  };
  expect(drawn(10)).toBe(true);
  expect(drawn(-10)).toBe(false);
});

describe('the police launch', () => {
  it.each([[170, 0], [-60, 150], [20, -170]])('comes from (%s, %s) alongside a boat that lies still, without ramming it, and keeps it in sight', (dx, dz) => {
    const hits: number[] = [], p = place('lowkey', undefined, undefined, undefined, (v) => void hits.push(v)), at = p.race!.gates[2], b = p.fleet.add('speedboat', at.x, at.z, 0.4);
    p.board(b);
    let caught = -1, seen = -1;
    for (let i = 0; i < 60 * 90 && caught < 0; i++) {
      const q = b.hull.position;
      if (p.pursue(1 / 60, { x: q.x, z: q.z, speed: Math.hypot(b.hull.velocity.x, b.hull.velocity.z) }, true)) caught = i / 60;
      if (!i) p.fleet.boats[p.fleet.boats.length - 1].hull.place(at.x + dx, 0, at.z + dz, 1);
      if (seen < 0 && p.sees(q.x, q.z)) seen = i / 60;
      p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    }
    expect(caught).toBeGreaterThan(5);
    expect(caught).toBeLessThan(45);
    expect(seen).toBeLessThan(caught);
    for (const v of hits) expect(v).toBeLessThan(3);
    p.pursue(1 / 60, null, false);
    expect(p.sees(at.x, at.z)).toBe(false);
  });
});

it('one star taken with the launch’s own boat lasts until the police get there, from however far they come', () => {
  const p = place('lowkey'), at = p.race!.gates[2], b = p.fleet.add('speedboat', at.x, at.z, 0.4), wanted = new WantedDirector();
  p.board(b);
  wanted.setHeatDirect(1, at.x, at.z);
  let caught = -1, far = 0;
  for (let i = 0; i < 60 * 60 && caught < 0 && wanted.stars; i++) {
    const q = b.hull.position;
    if (p.pursue(1 / 60, { x: q.x, z: q.z, speed: 0 }, true)) caught = i / 60;
    const l = p.fleet.boats[p.fleet.boats.length - 1].hull.position;
    if (!i) far = Math.hypot(l.x - q.x, l.z - q.z);
    wanted.step(1 / 60, q.x, q.z, p.sees(q.x, q.z), false, 0, 'the sea', 'police launch');
    p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
  }
  expect(far).toBeGreaterThan(250);
  expect(wanted.stars).toBe(1);
  expect(caught).toBeGreaterThan(0);
  // Ashore they are the business of others.
  p.pursue(1 / 60, { x: at.x, z: at.z, speed: 0 }, false);
  expect(p.sees(at.x, at.z)).toBe(false);
});

it('comes round the pier between them, and up to a boat that ran aground', () => {
  for (const [id, x, z] of [['lowkey', 148, -138], ['sterling', -260, 31], ['sterling', 234, -24], ['palmera', 328, -69], ['palmera', 298, -70], ['lowkey', 80, -121], ['sterling', -363, -61]] as const) {
    const p = place(id), b = p.fleet.add('speedboat', x, z, 0.7);
    p.board(b);
    let caught = false;
    for (let i = 0; i < 60 * 90 && !caught; i++) {
      const q = b.hull.position;
      caught = p.pursue(1 / 60, { x: q.x, z: q.z, speed: Math.hypot(b.hull.velocity.x, b.hull.velocity.z) }, true);
      p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    }
    expect(caught, `${id} ${x}, ${z}`).toBe(true);
  }
});

it('waits before the way in for somebody among the yachts, and has them there; nobody circles outside', () => {
  const p = place('palmera'), b = p.fleet.add('speedboat', 298, -70, 0.7);
  p.board(b);
  let caught = -1, astray = 0;
  const pursue = (): boolean => p.pursue(1 / 60, { x: b.hull.position.x, z: b.hull.position.z, speed: 0 }, true);
  for (let i = 0; i < 60 * 60 && caught < 0; i++) {
    if (pursue()) caught = i / 60;
    p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
  }
  const launch = p.fleet.boats[p.fleet.boats.length - 1].hull, at = launch.position.clone();
  expect(caught).toBeGreaterThan(10);
  expect(launch.speed).toBeLessThan(1);
  for (let i = 0; i < 60 * 30; i++) {
    pursue();
    p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    astray = Math.max(astray, at.distanceTo(launch.position));
  }
  expect(astray).toBeLessThan(8);
});

describe('a hard blow', () => {
  /** At this speed into the side of a fishing boat, out where there is room. */
  const crash = (kind: BoatKind, speed: number) => {
    const out: { x: number; z: number; from: { x: number; z: number } }[] = [], p = place('lowkey', undefined, (b, x, _y, z) => void out.push({ x, z, from: { x: b.hull.position.x, z: b.hull.position.z } }));
    const at = p.race!.start, b = p.fleet.add(kind, at.x, at.z, 0), long = b.spec.hull.length / 2;
    p.board(b);
    p.fleet.add('fishing', at.x, at.z + long + 4, Math.PI / 2);
    b.hull.velocity.set(0, 0, speed);
    for (let i = 0; i < 60; i++) p.step(1 / 60, { throttle: 0, steer: 0, boost: false });
    return { p, out };
  };
  it.each(['jetski', 'speedboat'] as const)('throws whoever steers the %s off, to where no hull is', (kind) => {
    const { p, out } = crash(kind, 18);
    expect(out.length).toBeGreaterThan(0);
    const { x, z, from } = out[0];
    expect(Math.hypot(x, z)).toBeGreaterThan(3);
    for (const t of [0.8, 1.1, 1.4]) expect(p.inHull(from.x + x * t, from.z + z * t)).toBe(false);
  });
  it('does nothing of the kind to somebody in a cabin, or at a walking pace', () => {
    for (const kind of ['rescue', 'fishing', 'police'] as const) expect(crash(kind, 18).out).toEqual([]);
    expect(crash('jetski', 3).out).toEqual([]);
  });
});
