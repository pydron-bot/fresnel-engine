import { sampleWorld } from '../../../tools/editor/worldSamples';
import { groundAt, segments, span, stride } from '../../../src/experimental/landscape';
import { tileAt } from '../../../src/experimental/worldTiles';
import type { GameProject } from '../../../src/experimental/projectStore';
import { projectRef } from '../../../src/experimental/projectManifest';
import { walkingGraph } from '../motion/document';
import { block } from '../shell/document';
import { packMission } from './document';
import { storyKind, type StoryFile, type MissionRef } from './story';

/** Two ways through the same pass. The amber trail crosses the south edge of the next tile. */
export function pass() {
  const world = {
    version: 1 as const,
    ...sampleWorld(),
    name: 'Beacon Pass',
    spawn: [0, -13] as [number, number],
  };
  for (const t of world.tiles) {
    if (t.x !== 0) continue;
    t.nodes = t.nodes.filter((n) => Math.abs(n.position[0]) > 4);
    for (let i = 0; i < t.terrain!.paint.length; i++) {
      const x = Math.abs((i % stride) - segments / 2);
      if (x <= 3) t.terrain!.paint[i] = x === 3 ? 0x967045 : 0xd6b47f;
    }
  }
  function put(name: string, x: number, z: number, dy: number, w: number, h: number, d: number, color: string) {
    const [tx, tz] = tileAt(x, z),
      t = world.tiles.find((t) => t.x === tx && t.z === tz)!;
    const y = groundAt(t.terrain, x - tx * span, z - tz * span);
    const n = block(name, [x, y + dy, z], [w, h, d], color);
    t.nodes.push(n);
    return n;
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const z = -13 - i * 2.8;
      put('Fir', side * (4 + (i % 3)), z, 0, 1.5, 2.6 + (i % 3), 1.5, i % 2 ? '#23624c' : '#39735c').prop = 'pine';
    }
    for (const z of [-19, -25, -31]) {
      const x = side * 1.85;
      put('Post', x, z, 1, 0.22, 2, 0.22, '#2b4356');
      put('Signal', x, z, 2, 0.38, 0.46, 0.38, z === -25 ? '#fe9e37' : '#57e2d2');
      put('Cap', x, z, 2.3, 0.47, 0.12, 0.47, '#24374f');
    }
  }
  put('Relay hut', -3.8, -26, 1, 2.9, 2, 2.9, '#c35036');
  put('Roof', -3.8, -26, 2.1, 3.3, 0.24, 3.3, '#253751');
  put('Window', -3.8, -24.5, 1.3, 1.8, 0.8, 0.08, '#ffcc70');
  put('Finish arch', 0, -31, 2.7, 4.3, 0.68, 0.45, '#246065');
  for (let i = 0; i < 6; i++)
    put('Beacon', 0, -37, i + 0.5, 1.8 - i * 0.18, 1, 1.8 - i * 0.18, i % 2 ? '#fff6d8' : '#e95230');
  put('Light', 0, -37, 6.4, 1.2, 0.8, 1.2, '#ffcd55');
  return world;
}
export async function addPass(project: GameProject) {
  let id = '';
  await project.commit('Make Beacon Pass', async (d) => {
    const scene = projectRef('world', await d.add('world', 'Beacon Pass', pass()));
    const graph = projectRef('motion', await d.add('motion', 'Trail guide', walkingGraph()));
    const chapters: MissionRef[] = [];
    for (const [i, title] of ['The fork', 'Lost signal', 'North light'].entries()) {
      const mission = await packMission(d, {
        scene,
        mix: { music: 0.5, effects: 0.8, source: '' },
        mission: {
          id: 'pass-' + i,
          title,
          seconds: 0,
          reward: [50, 150, 100][i],
          failOnWreck: false,
          goals: [
            {
              label: ['Reach the trail posts', 'Restore the relay', 'Light the beacon'][i],
              kind: 'walk',
              x: 0,
              z: -19 - i * 6,
              radius: 1.15,
              hold: 0,
            },
          ],
          ...(i === 0 && {
            story: [
              {
                speaker: 'Guide',
                line: 'The relay is down. Can we stop on the way to the beacon?',
                choices: [
                  { text: 'Repair the relay', next: null },
                  { text: 'Go straight through', next: null },
                ],
              },
            ],
          }),
        },
      });
      chapters.push(projectRef('studio-mission', await d.add('studio-mission', title, mission)));
    }
    const [a, b, c] = chapters;
    const story: StoryFile = {
      version: 1,
      scene,
      guide: { graph, name: 'Guide', wait: 3.5 },
      chapters: [
        { mission: a, next: b, when: { test: 'reply', value: 2, then: c } },
        { mission: b, next: c },
        { mission: c, next: null },
      ],
    };
    id = await d.add(storyKind.kind, 'Beacon Pass', story);
    d.set({ entry: projectRef(storyKind.kind, id) });
  });
  return id;
}
