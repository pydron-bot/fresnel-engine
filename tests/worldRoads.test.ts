import { describe, it, expect } from 'vitest';
import { sampleWorld } from '../tools/editor/worldSamples';
import {
  roadStyles,
  layoutRoads,
  gradeRoads,
  roadStation,
  roadGround,
  type RoadDesign,
} from '../src/experimental/worldRoads';
const { tiles } = sampleWorld();
const straight = (y = 0): RoadDesign => ({
  id: 'a',
  style: roadStyles.Street,
  points: [
    { x: -50, z: 0, y },
    { x: 50, z: 0, y },
  ],
});
const cross = (y = 0) => ({
  ...straight(),
  id: 'b',
  points: [
    { x: 0, y, z: -42 },
    { x: 0, y, z: 42 },
  ],
});
describe('Trail valley roads', () => {
  it('grades both copies of seams, removes the old bed and leaves the source intact', () => {
    const before = JSON.stringify(tiles);
    const { roads } = layoutRoads(tiles, [straight()]);
    const cut = gradeRoads(tiles, roads);
    for (const x of [-20, 20]) {
      const both = cut.filter((t) => t.z === 0 && Math.abs(t.x * 40 - x) === 20);
      expect(both.map((t) => roadGround([t], x, 0))).toEqual([-0.09, -0.09]);
    }
    expect(roadGround(cut, -10, 0)).toBeCloseTo(-0.09);
    expect(roadGround(cut, 10, 0)).toBeCloseTo(-0.09);
    const moved = gradeRoads(tiles, layoutRoads(tiles, [cross()]).roads);
    expect(roadGround(moved, 20, 0)).toBe(roadGround(tiles, 20, 0));
    expect(gradeRoads(tiles, [])).toEqual(tiles);
    expect(JSON.stringify(tiles)).toBe(before);
  });
  it('joins once on a shared vertex, flattens both approaches and excludes overpasses', () => {
    const { roads, crossings } = layoutRoads(tiles, [straight(), cross(1)]);
    expect(crossings).toHaveLength(1);
    for (const [i, a] of crossings[0].arms.entries()) expect(roadStation(roads[i], a.s + 2).y).toBeCloseTo(0.5);
    expect(layoutRoads(tiles, [straight(), cross(6)]).crossings).toHaveLength(0);
  });
  it('keeps the ground under a bridge and on top of a deep tunnel', () => {
    for (const y of [7, -7]) {
      const { roads } = layoutRoads(tiles, [straight(y)]);
      expect(roads[0].line.every((p) => p.section === (y > 0 ? 'bridge' : 'tunnel'))).toBe(true);
      expect(gradeRoads(tiles, roads)).toEqual(tiles);
    }
  });
  it('keeps IDs, interpolation and station queries deterministic', () => {
    const d = straight();
    d.points.splice(1, 0, { x: 0, y: 2, z: 10 });
    const a = layoutRoads(tiles, [d]);
    expect(a).toEqual(layoutRoads(tiles, JSON.parse(JSON.stringify([d]))));
    const r = a.roads[0];
    expect(roadStation(r, r.line.at(-1)!.s / 2)).toMatchObject({ y: 2, z: 10 });
    expect(() => layoutRoads(tiles, [d, d])).toThrow();
  });
});

import { driveRoad, roadBarriers } from '../src/experimental/worldRoads';
import { RoadProject } from '../tools/editor/roadProject';
it('sweeps both sides including at bridge entrances and in reverse', () => {
  const d = straight();
  d.points.splice(1, 0, { x: 0, z: 0, y: 7 });
  const [r] = layoutRoads(tiles, [d]).roads,
    b = roadBarriers(r, []);
  expect(b.length).toBeGreaterThan(10);
  for (const side of [1, -1]) {
    const enter = driveRoad(r, b, { s: 0, offset: side * 4 }, b[0].from - 1, side * 25);
    expect(enter.hit).toBe(true);
    expect(Math.abs(enter.offset) + 0.9).toBeLessThan(5);
    const back = driveRoad(r, b, { s: 100, offset: 0 }, -100, side * 90);
    expect(back.hit).toBe(true);
  }
});
it('one undo restores both borders, redo survives serialization and invalid edits do not change history', () => {
  const project = new RoadProject(tiles),
    before = JSON.stringify(project.layout);
  const initial = gradeRoads(tiles, project.layout.roads);
  project.edit((ds) => {
    ds[0].points[1].x = 5;
    ds[0].points[1].z = 30;
  });
  const after = JSON.stringify(project.layout);
  expect(after).not.toBe(before);
  project.undo();
  expect(JSON.stringify(project.layout)).toBe(before);
  expect(gradeRoads(tiles, project.layout.roads)).toEqual(initial);
  expect(() =>
    project.edit((ds) => {
      ds[0].points = [];
    }),
  ).toThrow();
  project.redo();
  expect(JSON.stringify(new RoadProject(tiles, JSON.parse(JSON.stringify(project.designs))).layout)).toBe(after);
});
it('drives all three alignments across borders without a vertical step', () => {
  const { roads, crossings } = new RoadProject(tiles).layout;
  expect(crossings).toHaveLength(1);
  for (const r of roads) {
    const barriers = roadBarriers(r, crossings);
    let car = driveRoad(r, barriers, { s: 0, offset: 0 }, 0, 0);
    while (car.s < r.line.at(-1)!.s) {
      const next = driveRoad(r, barriers, car, 0.2, 0);
      expect(Math.abs(next.y - car.y)).toBeLessThan(0.1);
      car = next;
    }
  }
});

import { roadMesh, trialCar } from '../tools/editor/roadMesh';
it('batches the full road kit into one finite surface within the phone budget', () => {
  const kit = roadMesh(new RoadProject(tiles)),
    car = trialCar();
  let triangles = 9 * 64 * 64 * 2;
  for (const mesh of [kit, car]) {
    const p = mesh.geometry.getAttribute('position');
    expect(p.array.every(Number.isFinite)).toBe(true);
    triangles += p.count / 3;
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  expect(triangles).toBeLessThan(310000);
});

import { tunnelOpening } from '../tools/editor/roadProject';
import { stride, segments, span } from '../src/experimental/landscape';

function steepFaces(project: RoadProject) {
  const { roads } = project.layout;
  let steep = 0,
    openings = 0;
  for (const {
    x,
    z,
    terrain: { heights: h },
  } of gradeRoads(project.source, roads)) {
    for (let row = 0; row < segments; row++)
      for (let col = 0; col < segments; col++) {
        const a = row * stride + col;
        for (const [i, j, k, offset] of [
          [a, a + stride, a + 1, 1 / 3],
          [a + stride, a + stride + 1, a + 1, 2 / 3],
        ]) {
          if (Math.max(h[i], h[j], h[k]) - Math.min(h[i], h[j], h[k]) < 2.8) continue;
          steep++;
          if (
            tunnelOpening(
              roads,
              span * (x - 0.5 + (col + offset) / segments),
              span * (z - 0.5 + (row + offset) / segments),
            )
          )
            openings++;
        }
      }
  }
  return { steep, openings };
}

it('cuts curtains at both R3 portals without lowering the roof at the next stations', () => {
  const project = new RoadProject(tiles);
  const r = project.layout.roads[2];
  const graded = gradeRoads(tiles, [r]);
  for (const side of [-1, 1]) {
    const samples = r.line.filter((p) => Math.sign(p.x + 10) === side && roadGround(tiles, p.x, p.z) - p.y > 4.25);
    expect(samples.length).toBeGreaterThan(10);
    for (const p of samples) expect(roadGround(graded, p.x, p.z)).toBeCloseTo(roadGround(tiles, p.x, p.z));
  }
  expect(steepFaces(project).openings).toBeGreaterThan(0);
});

it('keeps steep cut and fill triangles at the 8 m threshold and lets a lane cross the tunnel roof', () => {
  const flat = structuredClone(tiles);
  for (const t of flat) t.terrain.heights.fill(0);
  for (const y of [7.5, -7.5]) {
    const d = straight(y);
    d.style = { ...d.style, threshold: 8 };
    const { steep, openings } = steepFaces(new RoadProject(flat, [d]));
    expect(steep).toBeGreaterThan(0);
    expect(openings).toBe(0);
  }
  const over = { ...cross(1), style: roadStyles.Lane };
  for (const designs of [
    [straight(-6), over],
    [over, straight(-6)],
  ]) {
    const graded = gradeRoads(flat, layoutRoads(flat, designs).roads);
    expect(roadGround(graded, 0, 0)).toBeCloseTo(0.91);
  }
});

it('connects earthworks across R1 but keeps its elevated span separate', () => {
  const r1 = new RoadProject(tiles).designs[0];
  let high = 0,
    joined = 0;
  for (let x = -48; x <= 48; x += 2) {
    const side = cross();
    side.points = side.points.map((p) => ({ ...p, x, y: roadGround(tiles, x, p.z) }));
    const { crossings, roads } = layoutRoads(tiles, [r1, side]);
    const right = roads[0].line.findIndex((p) => p.x >= x);
    const a = roads[0].line[right - 1],
      b = roads[0].line[right];
    const z = a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x);
    if (!crossings.length) {
      const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      const [start, end] = side.points;
      const sideY = start.y + ((end.y - start.y) * (z - start.z)) / (end.z - start.z);
      const ground = roadGround(tiles, x, z);
      expect(Math.abs(y - sideY)).toBeGreaterThan(1.3);
      expect(Math.abs(y - ground) > r1.style.threshold || Math.abs(sideY - ground) > side.style.threshold).toBe(
        true,
      );
      high++;
    } else {
      expect(crossings).toHaveLength(1);
      const c = crossings[0];
      if (c.approach > 6.5) joined++;
      for (const [i, arm] of c.arms.entries()) expect(roadStation(roads[i], arm.s).y).toBeCloseTo(c.y);
    }
  }
  expect(high).toBeGreaterThan(0);
  expect(joined).toBeGreaterThan(0);
});
it('eases a 4 m earthwork gap for 20 m and respects separate bores', () => {
  const flat = structuredClone(tiles);
  for (const t of flat) t.terrain.heights.fill(0);
  const {
    roads,
    crossings: [c],
  } = layoutRoads(flat, [straight(-2), cross(2)]);
  expect(c.approach).toBe(20);
  const arm = c.arms[0];
  expect(roadStation(roads[0], arm.s + arm.reach + 10).y).toBeCloseTo(-1);
  expect(layoutRoads(flat, [cross(), straight(-5)]).crossings).toHaveLength(0);
});

it('explains how to recover when only the interpolated curve leaves the tiles', () => {
  const project = new RoadProject(tiles);
  const points = [
    { x: 0, y: 0, z: -48 },
    { x: 59, y: 0, z: -30 },
    { x: 59, y: 0, z: 40 },
  ];
  expect(() => project.edit((ds) => ds.push({ ...straight(), points }))).toThrow(/Undo the last point/);
  expect(project.canUndo).toBe(false);
});

it('keeps bridge supports off the street and its sidewalks', () => {
  const flat = structuredClone(tiles);
  for (const t of flat) t.terrain.heights.fill(0);
  const lower = cross();
  lower.points.forEach((p) => (p.x = 4));
  const mesh = roadMesh(new RoadProject(flat, [straight(6), lower]));
  const positions = mesh.geometry.getAttribute('position');
  let piers = 0;
  for (let i = 0; i < positions.count; i++) {
    if (positions.getY(i) > -1.3) continue;
    piers++;
    expect(Math.abs(positions.getX(i) - 4)).toBeGreaterThan(5);
  }
  expect(piers).toBeGreaterThan(0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});
