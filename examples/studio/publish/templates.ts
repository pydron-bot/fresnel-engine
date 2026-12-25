import { song } from '../../../src/audio/songSheet';
import { projectRef, type GameProject } from 'fresnel-engine/experimental';
import { block, provingGround, type Layout, type Item } from '../shell/document';
import { rallyHud } from '../shell/hudSample';

export const templates = {
  drive: 'Driving game · Pine Sprint',
  walk: 'Walk-about · Lantern Trail',
  empty: 'Empty game · open ground',
};
export type Template = keyof typeof templates;
function trail(): Item[] {
  const items: Item[] = [block('Path', [0, -0.45, -2], [3, 0.05, 29], '#bb9370')];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const tree = block(
        'Cedar',
        [side * (4 + (i % 3)), -0.5, 10 - i * 3],
        [2, 2 + (i % 3), 2],
        i % 2 ? '#21504c' : '#397467',
      );
      tree.prop = 'pine';
      items.push(tree);
      const z = 9 - i * 3;
      items.push(block('Post', [side * 1.65, -0.05, z], [0.2, 0.9, 0.2], '#523b33'));
      const lamp = block('Lantern', [side * 1.65, 0.52, z], [0.32, 0.32, 0.32], '#f49a45');
      lamp.rule = { trigger: { when: 'near', meters: 4 }, action: { do: 'glow', color: '#ffcb6e' } };
      items.push(lamp);
    }
  }
  // Keep the path visible through the gate. The middle rail owns the entire collision box.
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'Left' : 'Right';
    items.push(block(name + ' hinge post', [side * 1.56, 0.6, -1], [0.22, 2.2, 0.25], '#563827'));
    items.push(block(name + ' cap', [side * 1.56, 1.73, -1], [0.29, 0.12, 0.32], '#ffb530'));
  }
  const rail = block('Trail gate', [0, 0.48, -1], [2.96, 0.2, 0.14], '#27645e');
  rail.collider = { size: [1, 10, 1], offset: [0, 0, 0] };
  const leaves = [rail, block('Top rail', [0, 1.24, -1], [2.96, 0.16, 0.14], '#27645e')];
  for (let i = 0; i < 9; i++)
    leaves.push(block('Picket ' + (i + 1), [(i - 4) * 0.33, 0.57, -0.9], [0.16, 1.74, 0.08], '#bb703e'));
  for (const part of leaves) {
    part.rule = { trigger: { when: 'near', meters: 3 }, action: { do: 'open' } };
    items.push(part);
  }
  return items;
}

export async function applyTemplate(project: GameProject, key: Template) {
  await project.commit('Create ' + templates[key], async (draft) => {
    const driving = key === 'drive';
    const scene: Layout = driving
      ? provingGround()
      : { version: 1, spawn: [0, 9], nodes: key === 'walk' ? trail() : [] };
    const z = key === 'empty' ? 0 : -12;
    const half = driving ? 3.8 : 1.6;
    for (const side of [-1, 1])
      scene.nodes.push(
        block(
          side === -1 ? 'Left gate post' : 'Right gate post',
          [side * half, 1.4, z],
          [0.24, 3.8, 0.24],
          '#ffb530',
        ),
      );
    scene.nodes.push(block('Finish', [0, 3.15, z], [2 * half + 0.24, 0.4, 0.28], '#ffb530'));
    for (let i = 0; i < 8; i++)
      scene.nodes.push(
        block(
          'Finish stripe ' + (i + 1),
          [((i - 3.5) * half) / 4, -0.406, z],
          [half / 4, 0.014, 0.46],
          i % 2 ? '#212830' : '#faf7ea',
        ),
      );
    if (key !== 'empty') {
      const music = song({
        id: driving ? 'pine' : 'lantern',
        title: driving ? 'Pine Sprint' : 'Lantern Trail',
        key: 'D major',
        bpm: driving ? 132 : 88,
        play: { pad: 0.35, lead: 0.5, basslineTone: 'fm' },
        beats: { stride: 'punch x.......x....... .7, closed ..x...x...x...x. .4' },
        parts: {
          theme: {
            with: 'pad',
            chords: 'D | Bm7 | G | A',
            lead: '3 - 2 1 5 - . . | 6 - 5 - 3 - . .',
            ...(driving ? { bass: '1.1.5.8.1.1.5.8.', beat: 'stride' } : {}),
          },
        },
        form: 'theme',
      });
      Object.assign(scene, { music: projectRef('music', await draft.add('music', music.name, music)) });
      const display = rallyHud();
      if (!driving)
        display.widgets = display.widgets
          .filter((w) => w.id !== 'pace')
          .map((w) => (w.id === 'speed' ? { ...w, text: { en: 'Trail · {value} s' }, binding: 'seconds' } : w));
      scene.hud = projectRef('hud', await draft.add('hud', driving ? 'Dashboard' : 'Trail clock', display));
    }
    const id = await draft.add(
      'scene',
      key === 'drive' ? 'Pine Sprint' : key === 'walk' ? 'Lantern Trail' : 'Open ground',
      scene,
    );
    draft.set({ entry: projectRef('scene', id) });
  });
}
