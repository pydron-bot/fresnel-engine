import { compileFaceTake } from '../../../src/kits/characters/faceTake';
import { element, type Example } from './panel';

const faces: Example = ({ text, range, watch, view, say }) => {
  const line = text('Line', 'Map', 24);
  const speed = range('Reading speed', 0.5, 2, 0.25, 1);
  watch(() => {
    const take = compileFaceTake({
      version: 1,
      text: line(),
      mood: 'happy',
      strength: 1,
      speed: speed(),
      gazeX: 0,
      gazeY: 0,
      brow: 0,
      lids: 0,
      speech: 1,
      autoBlink: false,
      blinks: [],
    });
    // The take also includes a leading and trailing pause with no letter.
    const cues = take.cues.filter((cue) => cue.letter);
    const row = element('div');
    row.className = 'letters';
    for (const cue of cues) {
      const item = element('span');
      item.append(element('b', cue.letter.trim() || '·'), element('small', cue.shape));
      row.append(item);
    }
    view.replaceChildren(row);
    say(
      cues.length
        ? cues.length +
            (cues.length === 1 ? ' cue' : ' cues') +
            ' · last cue ends at ' +
            cues.at(-1)!.end.toFixed(2) +
            ' s'
        : 'Enter a line to see mouth cues.',
    );
  });
};
export default faces;
