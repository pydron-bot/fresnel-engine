import { test, expect } from 'vitest';
import { Vector3 } from 'three';
import { SceneHistory, box, encodeScene, decodeScene, type SceneDocument } from '../src/experimental/scene';
import { ScopeCapture } from '../src/experimental/capture';
import { inspectGlb } from '../src/experimental/glb';
import { outline, planCells, detached, route } from '../src/experimental/spatial';
import { blendWeights, solveTwoBone, limitGrip } from '../src/experimental/motion';
import { stepWeather, SceneReplica } from '../src/experimental/timeline';
function scene(): SceneDocument {
  return { version: 1, nodes: [box('root'), { ...box('child'), parent: 'root' }] };
}
test('hierarchy round trip and atomic edits', () => {
  const h = new SceneHistory(scene());
  expect(decodeScene(encodeScene(scene()))).toEqual(scene());
  expect(() => h.edit((d) => (d.nodes[0].parent = 'child'))).toThrow();
  expect(() => h.edit((d) => (d.nodes[1].id = 'root'))).toThrow();
  expect(() => h.edit((d) => (d.nodes[1].parent = 'absent'))).toThrow();
  expect(h.read()).toEqual(scene());
});
test('material undo, redo and invalidation after a fork', () => {
  const h = new SceneHistory(scene());
  h.edit((d) => (d.nodes[1].surface.color = '#ff0000'));
  h.undo();
  expect(h.read()).toEqual(scene());
  h.redo();
  expect(h.read().nodes[1].surface.color).toBe('#ff0000');
  h.undo();
  h.edit((d) => (d.nodes[0].position[0] = 2));
  h.redo();
  expect(h.read().nodes[1].surface).toEqual(box('x').surface);
  expect(() => h.edit((d) => (d.nodes[0].surface.roughness = 2))).toThrow();
});
test('bounded CPU timing ring', () => {
  const c = new ScopeCapture('test', 3);
  for (const x of [90, 2, 3, 8]) c.record(x);
  expect(c.report()).toMatchObject({ count: 3, p50: 3, p95: 8 });
});
test('GLB metadata and corrupt lengths', () => {
  const json = JSON.stringify({ asset: { version: '2.0' }, materials: [{}] });
  const bytes = new ArrayBuffer(20 + Math.ceil(json.length / 4) * 4);
  const v = new DataView(bytes);
  [0x46546c67, 2, bytes.byteLength, bytes.byteLength - 20, 0x4e4f534a].forEach((n, i) =>
    v.setUint32(i * 4, n, true),
  );
  new Uint8Array(bytes, 20).set(new TextEncoder().encode(json.padEnd(bytes.byteLength - 20)));
  expect(inspectGlb(bytes).materials).toBe(1);
  expect(() => inspectGlb(bytes.slice(0, -1))).toThrow();
});
test('oriented debug bounds and explicit base height', () => {
  const r = outline({
    kind: 'obb',
    id: 'a',
    tag: '',
    baseY: 2,
    height: 4,
    cx: 0,
    cz: 0,
    cos: 0,
    sin: 1,
    halfW: 2,
    halfD: 1,
  });
  expect(r.points[0]).toEqual([-1, 2]);
  expect(r.y).toEqual([2, 6]);
});
test('negative cells, hysteresis, budget and teleport', () => {
  expect(planCells(-0.1, 0, 10, 0, new Set(['0,0', '9,9']), 1)).toEqual({ load: ['-1,0'], evict: ['9,9'] });
  expect(planCells(1000, 0, 10, 2, new Set(), 2).load[0]).toBe('100,0');
});
test('anchored fragments remain attached until the final support breaks', () => {
  const parts = ['a', 'b', 'roof'].map((id) => ({
    id,
    anchored: id !== 'roof',
    neighbors: id === 'roof' ? [] : ['roof'],
  }));
  expect(detached(parts, new Set(['a']))).toEqual([]);
  expect(detached(parts, new Set(['a', 'b']))).toEqual(['roof']);
});
test('speed weights clamp and normalize', () => {
  expect(blendWeights([0, 2, 6], 4)).toEqual([0, 0.5, 0.5]);
  expect(blendWeights([0, 2], 3)).toEqual([0, 1]);
  expect(() => blendWeights([1, 1], 1)).toThrow();
});
test('route respects clearance and unloaded cells', () => {
  const graph = new Map([
    [
      'a',
      [
        { to: 'b', width: 1, cost: 1 },
        { to: 'c', width: 2, cost: 2 },
      ],
    ],
    ['c', [{ to: 'b', width: 2, cost: 1 }]],
    ['b', []],
  ]);
  expect(route(graph, 'a', 'b', 1.5)).toEqual(['a', 'c', 'b']);
  graph.delete('c');
  expect(route(graph, 'a', 'b', 1.5)).toBeNull();
});
test('two-bone IK preserves lengths for folded, extended and collinear inputs', () => {
  for (const x of [0, 0.5, 1, 3]) {
    const target = new Vector3(x, 0, 0);
    const { joint, end } = solveTwoBone(new Vector3(), target, target, 1, 1);
    expect(joint.length()).toBeCloseTo(1);
    expect(joint.distanceTo(end)).toBeCloseTo(1);
    expect(end.x).toBeCloseTo(Math.min(2, x));
  }
});
test('friction circle and airborne wheel', () => {
  expect(limitGrip(6, 8, 10, 0.5)).toEqual([3, 4]);
  expect(limitGrip(-4, 2, 0, 1)).toEqual([0, 0]);
});
test('wetness survives a mid-storm checkpoint', () => {
  let s = { seed: 1234, tick: 0, rain: 0, wetness: 0 };
  for (let i = 0; i < 200; i++) s = stepWeather(s);
  expect(s.wetness).toBeGreaterThan(0);
  let copy = JSON.parse(JSON.stringify(s));
  for (let i = 0; i < 7200; i++) {
    s = stepWeather(s);
    copy = stepWeather(copy);
  }
  expect(copy).toEqual(s);
  expect(s.wetness).toBeLessThanOrEqual(1);
});
test('full snapshot convergence after loss, duplication and reordering', () => {
  const a = new SceneReplica(),
    b = new SceneReplica(),
    spawn = encodeScene(scene()),
    empty = encodeScene({ version: 1, nodes: [] });
  a.receive(1, spawn);
  b.receive(2, spawn);
  for (const c of [a, b]) {
    expect(() => c.receive(3, '{}')).toThrow();
    expect(c.receive(3, empty)).toBe(true);
    expect(c.receive(3, spawn)).toBe(false);
    expect(c.receive(1, spawn)).toBe(false);
    expect(c.read().nodes).toEqual([]);
  }
});
