import { projectRef } from '../../../src/experimental/projectManifest';
import { validateGame, type Setting } from '../../studio/game/book';
import type { Example } from './panel';

const game: Example = ({ select, steps, watch, say }) => {
  const first = select('Starts in', ['Bay', 'Ridge']);
  const destination = select('Second road from Bay', ['Use south', 'Reuse east']);
  const bay = projectRef('curbside-map', 'd-0000000000000001');
  const ridge = projectRef('curbside-map', 'd-0000000000000002');
  const mill = projectRef('curbside-map', 'd-0000000000000003');
  watch(() => {
    const exit = destination() === 'Reuse east' ? 'east' : 'south';
    const setting: Setting = {
      version: 1,
      title: 'Coast Road',
      family: 'curbside',
      first: first() === 'Bay' ? bay : ridge,
      props: [],
      weapons: {},
      roads: [
        [
          { town: bay, node: 'east' },
          { town: ridge, node: 'west' },
        ],
        [
          { town: bay, node: exit },
          { town: mill, node: 'north' },
        ],
      ],
    };
    steps(['Ridge', 'Bay', 'Mill'], setting.first === bay ? 1 : 0);
    try {
      validateGame(setting);
      say('Start in ' + first() + ' · Bay east to Ridge · Bay south to Mill');
    } catch (error) {
      say(error instanceof Error ? error.message : String(error));
    }
  });
};
export default game;
