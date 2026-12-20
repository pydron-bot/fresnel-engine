import { expect, test } from 'vitest';
import * as T from 'three/webgpu';
import { starterGraph, canonicalGraph, type SurfaceGraph } from '../src/experimental/shaderGraph';
import { applySurfaceGraph, previewSurfaceGraphValues } from '../src/experimental/shaderMaterial';
import { VisualRules, validateVisualRule, type VisualRule } from '../src/experimental/visual';
import { SceneRuntime } from '../src/experimental/runtime';
import { SceneHistory, box, encodeScene } from '../src/experimental/scene';
import { exportProject, importProject } from '../src/experimental/project';
import { exportPrefab, instantiatePrefab } from '../src/experimental/prefab';
import {
  cloneSurface,
  surfaceKey,
  applyMaterialPreset,
  encodeMaterialPreset,
  decodeMaterialPreset,
  surfacesEqual,
} from '../src/experimental/materials';
import { signalsSample } from '../tools/editor/gateSample';
import { createStudioMaterial, disposeSurfaceMaterial, textureCacheStats } from '../tools/editor/materials';

test('shader graphs allow forward references and reject broken outputs, cycles and unknown fields', () => {
  const graph = starterGraph();
  graph.nodes.reverse();
  expect(canonicalGraph(graph)).toEqual(graph);
  for (const bad of [
    null,
    { ...graph, color: 'Stripes' },
    { ...graph, roughness: 'Ink' },
    { ...graph, code: 'custom' },
    { ...graph, nodes: [...graph.nodes, graph.nodes[0]] },
    { ...graph, nodes: Array(25).fill(graph.nodes[0]) },
    ...[
      { kind: 'color', value: '#777777', script: true },
      { kind: 'scalar', value: NaN },
      { kind: 'scalar', value: 1.01 },
      { kind: 'bands', scale: -1 },
      { kind: 'checker', scale: 100 },
      { kind: 'js' },
      { kind: 'multiply', a: 'Stripes', b: 'missing' },
      { kind: 'mix', a: 'Ink', b: 'Paint', mask: 'Ink' },
      { kind: 'invert', input: 'Detached' },
    ].map((n) => ({ ...graph, nodes: [...graph.nodes, { id: 'Detached', ...n }] })),
  ])
    expect(() => canonicalGraph(bad as SurfaceGraph)).toThrow();
  const a = { kind: 'invert', id: 'Left', input: 'Right' } as const;
  const b = { kind: 'invert', id: 'Right', input: 'Left' } as const;
  expect(() => canonicalGraph({ ...graph, nodes: [...graph.nodes, a, b] })).toThrow(/cycle/);
});

test('graph material compiles shared inputs, preserves map ownership and supports unbinding roughness', () => {
  const surface = box('Pattern').surface;
  surface.map = { pattern: 'grid' };
  const base = createStudioMaterial(surface);
  expect(base).toBeInstanceOf(T.MeshStandardMaterial);
  const graph = starterGraph();
  graph.nodes.push(
    { kind: 'checker', id: 'Board', scale: 6 },
    { kind: 'scalar', id: 'Strength', value: 0.6 },
    { kind: 'multiply', id: 'Mask', a: 'Board', b: 'Strength' },
  );
  graph.roughness = 'Mask';
  const mat = createStudioMaterial({ ...surface, shader: graph }) as T.MeshStandardNodeMaterial;
  expect(mat).toBeInstanceOf(T.MeshStandardNodeMaterial);
  expect(mat.colorNode).toBeTruthy();
  expect(mat.roughnessNode).toBeTruthy();
  expect(mat.map).toBe(base.map);
  expect(textureCacheStats()).toEqual({ entries: 1, users: 2 });
  const original = mat.colorNode;
  const version = mat.version;
  graph.nodes[0] = { kind: 'color', id: 'Ink', value: '#ffffff' };
  expect(previewSurfaceGraphValues(mat, graph)).toBe(true);
  expect(previewSurfaceGraphValues(mat, { ...graph, color: 'Ink' })).toBe(false);
  expect(mat.version).toBe(version);
  expect(mat.colorNode).toBe(original);
  expect(() => applySurfaceGraph(mat, { ...graph, color: 'Missing' })).toThrow();
  expect(mat.colorNode).toBe(original);
  delete graph.roughness;
  applySurfaceGraph(mat, graph);
  expect(mat.roughnessNode).toBeNull();
  disposeSurfaceMaterial(mat);
  expect(textureCacheStats()).toEqual({ entries: 1, users: 1 });
  disposeSurfaceMaterial(base);
  expect(textureCacheStats()).toEqual({ entries: 0, users: 0 });
});

test('shared preset graph, project, prefab and history round trips preserve links and sequences', () => {
  const scene = signalsSample(),
    door = scene.nodes[1];
  const preset = decodeMaterialPreset(
    encodeMaterialPreset({ id: 'Warning', format: 'fresnel-material-v1', surface: door.surface }),
  );
  expect(applyMaterialPreset(scene, ['Door', 'Header'], preset)).toBe(2);
  const other = scene.nodes[2];
  expect(door.surface.shader).not.toBe(other.surface.shader);
  expect(surfaceKey(door.surface)).toBe(surfaceKey(cloneSurface(other.surface)));
  const history = new SceneHistory(scene);
  expect(() => history.edit((d) => (d.nodes[1].surface.shader!.color = 'Missing'))).toThrow();
  expect(history.dirty).toBe(false);
  history.edit((d) => {
    delete d.nodes[1].surface.shader;
    delete d.nodes[1].preset;
    delete d.nodes[1].rule;
  });
  expect(surfacesEqual(history.read().nodes[1].surface, other.surface)).toBe(false);
  history.undo();
  expect(history.read()).toEqual(scene);
  history.redo();
  expect(history.read().nodes[1].rule).toBeUndefined();
  const project = { scene, models: new Map() };
  const text = exportProject(project);
  expect(importProject(text).scene).toEqual(scene);
  expect(() => importProject(text.replace('"Paint"', '"Invalid"'))).toThrow();
  const copy = instantiatePrefab(project, exportPrefab(project, 'Door'));
  const clone = copy.scene.nodes.find((n) => n.id === copy.rootId)!;
  expect(clone.surface).toEqual(door.surface);
  expect(clone.rule).toEqual(door.rule);
});

test('Signals changes the gate three times and removes its collider at exactly three seconds', () => {
  const scene = signalsSample(),
    before = encodeScene(scene);
  for (let run = 0; run < 2; run++) {
    const actions: string[] = [];
    const sim = new SceneRuntime(scene, {
      onRule: (id, a) => {
        if (id === 'Door') actions.push(a.do);
      },
    });
    for (let tick = 1; tick <= 180; tick++) {
      sim.step();
      expect(actions).toHaveLength(1 + Math.floor((tick - 1) / 60));
    }
    expect(sim.collision.get('Door')).toBeTruthy();
    sim.step();
    sim.step();
    expect(sim.collision.get('Door')).toBeFalsy();
    expect(actions).toEqual(['glow', 'glow', 'glow', 'open']);
    expect(sim.rules!.executed).toBe(7);
    expect(encodeScene(scene)).toEqual(before);
  }
});

test('near latches once, fractional waits round up and invalid sequences cannot start', () => {
  const rule: VisualRule = {
    trigger: { when: 'near', meters: 1 },
    action: { do: 'tint', color: '#000000' },
    then: [{ seconds: 0.02, action: { do: 'open' } }],
  };
  const sim = new VisualRules([{ id: 'Gate', rule, x: 0, z: 0 }]);
  const actions: string[] = [];
  for (const tick of [1, 2, 3, 4, 5, 6]) {
    sim.step(tick, { x: tick === 3 ? 0 : 2, z: 0 }, false, (_, a) => actions.push(tick + a.do));
  }
  expect(actions).toEqual(['3tint', '5open']);
  const end = rule.then![0];
  for (const then of [
    null,
    {},
    Array(16).fill(end),
    [end, end],
    [{ ...end, seconds: 0 }],
    [{ ...end, seconds: Infinity }],
    [{ ...end, action: { do: 'glow', color: 'red' } }],
    [{ ...end, action: { do: 'script' } }],
  ]) {
    expect(() => validateVisualRule({ ...rule, then } as VisualRule)).toThrow();
  }
});
