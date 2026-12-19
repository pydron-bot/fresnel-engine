import { test, expect } from 'vitest';
import { SceneRuntime } from '../src/experimental/runtime';
import { SceneHistory, box, encodeScene, type SceneDocument } from '../src/experimental/scene';
import { flatPatch, stamp, groundAt, stride } from '../src/experimental/landscape';
import { importProject, exportProject } from '../src/experimental/project';
test('terrain follows both rendered triangles and patch edges', () => {
  const t = flatPatch();
  t.heights[0] = 1;
  t.heights[1] = 2;
  t.heights[stride] = 3;
  t.heights[stride + 1] = 6;
  expect(groundAt(t, -20 + 0.625 * 0.25, -20 + 0.625 * 0.25)).toBeCloseTo(1.75);
  expect(groundAt(t, -20 + 0.625 * 0.75, -20 + 0.625 * 0.75)).toBeCloseTo(4.25);
  t.heights[t.heights.length - 1] = 8;
  expect(groundAt(t, 20, 20)).toBe(8);
  expect(groundAt(t, 21, 20)).toBe(-0.5);
});
test('height strokes and paint persist as independent undoable operations', () => {
  const h = new SceneHistory({ version: 1, nodes: [], terrain: flatPatch() });
  h.edit((d) => stamp(d.terrain!, 'raise', 0, 0, 1, 0));
  h.edit((d) => stamp(d.terrain!, 'paint', 0, 0, 1, 0x557733));
  expect(groundAt(h.read().terrain, 0, 0)).toBeCloseTo(-0.2);
  const project = importProject(exportProject({ scene: h.read(), models: new Map() }));
  expect(project.scene.terrain!.paint).toContain(0x557733);
  h.undo();
  expect(h.read().terrain!.paint).not.toContain(0x557733);
  h.undo();
  expect(groundAt(h.read().terrain, 0, 0)).toBe(-0.5);
  expect(() => h.edit((d) => d.terrain!.heights.pop())).toThrow();
  expect(() => h.edit((d) => (d.spawn = [21, 0]))).toThrow();
});
test('level, smooth and lower stamps affect the terrain locally', () => {
  const t = flatPatch();
  stamp(t, 'flatten', 0, 0, 1, 2);
  expect(groundAt(t, 0, 0)).toBe(2);
  stamp(t, 'smooth', 0, 0, 1, 0);
  expect(groundAt(t, 0, 0)).toBeLessThan(2);
  stamp(t, 'lower', 5, 0, 1, 0);
  expect(groundAt(t, 5, 0)).toBeCloseTo(-0.8);
  expect(groundAt(t, -10, 0)).toBe(-0.5);
});
test('player collides with authored walls, pauses and steps without touching authored state', () => {
  const doc: SceneDocument = {
    version: 1,
    nodes: [{ ...box('wall'), collider: { size: [4, 2, 1], offset: [0, 0, 0] } }],
  };
  const original = encodeScene(doc);
  const runtime = new SceneRuntime(doc);
  runtime.keys.add('KeyW');
  for (let i = 0; i < 120; i++) runtime.step();
  expect(runtime.player.z).toBeCloseTo(0.78, 3);
  runtime.paused = true;
  runtime.advance(0);
  runtime.advance(100);
  expect(runtime.ticks).toBe(120);
  runtime.step();
  expect(runtime.ticks).toBe(121);
  runtime.dispose();
  runtime.step();
  expect(runtime.ticks).toBe(121);
  expect(encodeScene(doc)).toBe(original);
});
test('runtime spawns at terrain height and lands after a jump', () => {
  const terrain = flatPatch();
  stamp(terrain, 'raise', 3.125, 0, 1, 0);
  const runtime = new SceneRuntime({ version: 1, terrain, nodes: [], spawn: [3.125, 0] });
  expect(runtime.player.y).toBeCloseTo(-0.2);
  runtime.keys.add('Space');
  runtime.step();
  expect(runtime.player.y).toBeGreaterThan(-0.2);
  for (let i = 0; i < 120; i++) runtime.step();
  expect(runtime.player.y).toBeCloseTo(-0.2);
  runtime.dispose();
});
