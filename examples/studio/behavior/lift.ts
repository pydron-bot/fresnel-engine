import type { EntityEdit } from '../../../src/experimental/components';
import { projectRef } from '../../../src/experimental/projectManifest';
import type { Triple } from '../../../src/experimental/scene';

export const liftSource = `export const fields = { height: 3, speed: 1.5 };

export function update(game: Game): void {
  if (fields.speed <= 0 || fields.speed > 3.9) throw new Error("Use speed above 0 and up to 3.9");
  if (fields.height <= 0 || fields.height > 10) throw new Error("Use height above 0 and up to 10");
  if (game.standing) {
    game.state = game.state + fields.speed * game.dt;
    if (game.state >= fields.height) {
      game.state = fields.height;
      game.say("At the top · step off to return");
    } else {
      game.say("Going up");
    }
  } else {
    game.state = game.state - fields.speed * game.dt;
    if (game.state <= 0) {
      game.state = 0;
      game.say("Walk onto the teal lift");
    }
  }
  game.lift(game.state);
}
`;

/** Walk straight ahead from spawn. The deck starts two centimetres above the apron. */
export async function liftRide(edit: EntityEdit) {
  const draft = edit.draft;
  const script = await draft.add('behavior', 'Lift', { format: 'fresnel-behavior-v1', source: liftSource });
  const scene = await edit.create('Lift ride', 'Scenes');
  const deck = scene.add('Platform', {
    components: {
      transform: { position: [0, -0.16, 0] },
      block: { size: [3.8, 0.18, 4] },
      paint: { color: '#18baaa' },
      behavior: { script: projectRef('behavior', script) },
    },
  });
  function part(name: string, position: Triple, size: Triple, color: string, parent?: string) {
    scene.add(name, { parent, components: { transform: { position }, block: { size }, paint: { color } } });
  }
  for (const side of [-1, 1]) {
    const label = side === -1 ? 'Left' : 'Right';
    part(label + ' edge', [1.79 * side, 0.18, 0], [0.15, 0.02, 3.98], '#ffd062', deck);
    part(label + ' guide', [2.18 * side, 0, 0], [0.28, 6.2, 0.4], '#28506b');
    for (let i = 1; i <= 6; i++) part(label + ' mark ' + i, [2.18 * side, i, 0], [0.31, 0.08, 0.43], '#f8c75c');
    part(label + ' rail', [1.82 * side, 0.96, 0], [0.07, 0.09, 3.86], '#f5b748', deck);
    for (const z of [-1.83, 1.83])
      part(label + (z < 0 ? ' far' : ' near') + ' post', [1.82 * side, 0.2, z], [0.07, 0.8, 0.07], '#425268', deck);
  }
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'West' : 'East';
    part(name + ' station', [5 * side, 0, -4], [5, 2.88, 2.8], '#376484');
    part(name + ' trim', [5 * side, 2.88, -4], [5.1, 0.14, 2.9], '#fbb843');
  }
  for (let i = 0; i < 11; i++) {
    const h = 1 + ((i * 13) % 9) * 0.48;
    part('Tower ' + (i + 1), [(i - 5) * 3, 0, -12 - (i % 2) * 3], [2.5, h, 3], i % 2 ? '#6a8394' : '#476780');
  }
  if (!draft.manifest.entry) draft.set({ entry: projectRef('entities', scene.id) });
  return { script, scene: scene.id, deck };
}
