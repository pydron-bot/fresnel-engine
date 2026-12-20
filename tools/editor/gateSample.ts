import { starterGraph } from '../../src/experimental/shaderGraph';
import { box, type SceneDocument, type Triple } from '../../src/experimental/scene';

/** A normal Studio scene. All behavior is stored in the same editable blocks as user projects. */
export function gateSample(): SceneDocument {
  const root = box('Checkpoint');
  root.group = true;
  const doc: SceneDocument = { version: 1, nodes: [root] };
  function part(
    name: string,
    color: string,
    position: Triple,
    scale: Triple,
    solid = false,
    parent: string | null = root.id,
  ) {
    const node = box(name);
    node.parent = parent;
    node.position = position;
    node.scale = scale;
    node.surface.color = color;
    if (solid) node.collider = { offset: [0, 0, 0], size: [1, 1, 1] };
    doc.nodes.push(node);
    return node;
  }
  const door = part('Door', '#16687b', [0, 1.1, 0], [2.38, 2.2, 0.19], true);
  door.rule = { trigger: { when: 'near', meters: 2.5 }, action: { do: 'open' } };
  part('Header', '#263345', [0, 2.45, 0], [3.7, 0.5, 0.62]);
  const indicator = part('Signal', '#ff7a44', [0, 2.45, 0], [1.95, 0.16, 0.72]);
  indicator.rule = { trigger: { when: 'near', meters: 2.5 }, action: { do: 'tint', color: '#24ffac' } };
  for (const side of [-1, 1]) {
    const x = side * 1.45;
    const name = side === -1 ? 'Left' : 'Right';
    part(name + ' post', '#29364b', [x, 1.1, 0], [0.5, 2.2, 0.5], true);
    part(name + ' base', '#111a28', [x, 0.17, 0], [0.72, 0.34, 0.66]);
    part(name + ' trim', '#f8cc82', [x, 1.19, 0.262], [0.075, 1.6, 0.035]);
    part(name + ' edge', '#5a6f88', [side * 2.05, 0.015, 0], [0.15, 0.03, 12], false, null);
  }
  part('Walkway', '#253343', [0, -0.044, 0], [4, 0.1, 12], false, null);
  for (let i = 0; i < 8; i++)
    part('Path ' + (i + 1), '#e0b766', [0, 0.02, 5.3 - i * 1.5], [0.09, 0.02, 0.72], false, null);
  return doc;
}

/** A traffic signal and striped barrier. No special playback logic is needed for this sample. */
export function signalsSample(): SceneDocument {
  const doc = gateSample();
  const door = doc.nodes.find((n) => n.id === 'Door')!;
  door.surface = { color: '#ffffff', roughness: 0.84, metalness: 0.18, shader: starterGraph() };
  door.rule = {
    trigger: { when: 'start' },
    action: { do: 'glow', color: '#651607' },
    then: [
      { seconds: 1, action: { do: 'glow', color: '#995415' } },
      { seconds: 1, action: { do: 'glow', color: '#006741' } },
      { seconds: 1, action: { do: 'open' } },
    ],
  };
  const signal = doc.nodes.find((n) => n.id === 'Signal')!;
  signal.surface.color = '#271714';
  signal.rule = {
    trigger: { when: 'start' },
    action: { do: 'glow', color: '#ff2e15' },
    then: [
      { seconds: 1, action: { do: 'glow', color: '#ffac06' } },
      { seconds: 1, action: { do: 'glow', color: '#00ff91' } },
    ],
  };
  return doc;
}
