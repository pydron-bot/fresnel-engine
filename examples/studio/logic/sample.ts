import type { EntityEdit } from '../../../src/experimental/components';
import { projectRef } from '../../../src/experimental/projectManifest';
import type { LogicFile } from './graph';
export function bellGate(): LogicFile {
  return {
    format: 'fresnel-logic-v1',
    blocks: [
      { id: 'start', kind: 'start', x: 22, y: 26 },
      { id: 'delay', kind: 'timer', seconds: 1, x: 232, y: 26 },
      { id: 'count', kind: 'counter', add: 1, x: 442, y: 26 },
      { id: 'check', kind: 'condition', atLeast: 3, x: 652, y: 26 },
      { id: 'open', kind: 'move', height: 3, degrees: 0, x: 652, y: 192 },
      { id: 'bell', kind: 'sound', cue: 'bell', x: 442, y: 192 },
      { id: 'touch', kind: 'touch', radius: 3, x: 22, y: 192 },
    ],
    wires: [
      { from: 'start', port: 'next', to: 'delay' },
      { from: 'delay', port: 'next', to: 'count' },
      { from: 'count', port: 'next', to: 'check' },
      { from: 'check', port: 'no', to: 'delay' },
      { from: 'check', port: 'next', to: 'open' },
      { from: 'open', port: 'next', to: 'bell' },
      { from: 'touch', port: 'next', to: 'count' },
    ],
  };
}
export async function createGate(edit: EntityEdit, compact = false) {
  const d = edit.draft;
  const example = bellGate();
  if (compact) {
    const positions = [
      [13, 16],
      [207, 16],
      [207, 180],
      [13, 180],
      [13, 347],
      [207, 347],
      [13, 496],
    ];
    example.blocks.forEach((b, i) => {
      [b.x, b.y] = positions[i];
    });
  }
  const graph = await d.add('logic', 'Bell gate', example);
  const scene = await edit.create('Bell walk', 'Scenes');
  const gate = scene.add('Bell gate', {
    components: {
      transform: {},
      block: { size: [3.8, 2.4, 0.18] },
      paint: { color: '#16847e' },
      behavior: { graph: projectRef('logic', graph), barrier: true },
    },
  });
  for (const x of [-2.08, 2.08])
    scene.add('Post', {
      components: {
        transform: { position: [x, 0, 0] },
        block: { size: [0.32, 5.6, 0.32] },
        paint: { color: '#363858' },
      },
    });
  for (const x of [-1, 0, 1])
    scene.add('Bell light', {
      parent: gate,
      components: {
        transform: { position: [x, 1.55, 0.13] },
        block: { size: [0.38, 0.38, 0.12] },
        paint: { color: '#ffc15e' },
      },
    });
  if (!d.manifest.entry) d.set({ entry: projectRef('entities', scene.id) });
  return { graph, gate, scene: scene.id };
}
