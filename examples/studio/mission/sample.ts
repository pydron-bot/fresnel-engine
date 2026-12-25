import { block } from '../shell/document';
import type { SceneDocument } from '../../../src/experimental/scene';

/** All scenery is editable with the regular scene tools. The walking lane stays clear. */
export function ridge(): SceneDocument {
  const nodes = [
    block('Service road', [0, -0.45, 0], [5.2, 0.06, 39], '#66788b'),
    block('Relay hut', [5, 1, -10], [5, 3, 4], '#e97c51'),
    block('Roof', [5, 2.6, -10], [5.6, 0.2, 4.6], '#283d53'),
    block('Glass', [5, 1.3, -7.96], [4, 0.75, 0.1], '#29455e'),
    block('Beacon', [0, 6.3, -10], [0.5, 0.5, 0.5], '#ff754a'),
  ];
  for (const side of [-1, 1]) {
    nodes.push(block('Shoulder', [side * 2.45, -0.397, 0], [0.08, 0.03, 39], '#ffce77'));
    for (let i = 0; i < 7; i++) {
      const z = 11 - i * 4;
      const x = side * (6 + (i % 3) * 1.6);
      const y = 1 + (i % 4) * 0.4;
      nodes.push(
        {
          ...block('Cedar', [x, -0.5, z], [1.9, 1.7 + y, 1.9], i % 2 ? '#266260' : '#2e8171'),
          prop: 'pine' as const,
        },
        block('Marker', [side * 2.8, 0, z], [0.17, 1, 0.17], '#ffbd58'),
      );
    }
    for (let i = 0; i < 5; i++) {
      nodes.push(
        block(
          'Mast',
          [side * (1.4 - i * 0.21), i * 1.3 + 0.2, -10],
          [0.24, 1.42, 0.24],
          i % 2 ? '#edf5fd' : '#c54227',
        ),
      );
      if (side < 0) nodes.push(block('Brace', [0, i * 1.3 + 0.9, -10], [2.95 - i * 0.4, 0.13, 0.16], '#293e53'));
      const span = 2.8 - i * 0.42;
      const brace = block(
        'Diagonal',
        [0, i * 1.3 + 0.2, -10 + side * 0.12],
        [Math.hypot(span, 1.3), 0.08, 0.08],
        '#324b61',
      );
      const angle = (side * Math.atan2(1.3, span)) / 2;
      brace.rotation = [0, 0, Math.sin(angle), Math.cos(angle)];
      nodes.push(brace);
    }
  }
  return { version: 1, spawn: [0, 5], nodes };
}
