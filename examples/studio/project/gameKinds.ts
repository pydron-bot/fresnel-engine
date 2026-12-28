/** The kinds of document the two games own. Without their places and models, so a worker or the command line can check them. */
import {gameKind} from '../game/book';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { readMap } from '../../curbside-city/workshop/roads';
import { buildMap, upgradeDoc, type EditorDoc } from '../../tethered/src/editor/doc.ts';
import { parseMap } from '../../tethered/src/sim/mapio.ts';

const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;
export const gameKinds: ProjectDocumentKind[] = [
  gameKind,
  {
    kind: 'curbside-map',
    label: 'map',
    folder: 'Worlds',
    extension: 'curbside.json',
    check: (data) => void readMap(JSON.stringify(data)),
    describe: (d: { props?: unknown[] }) => `Curbside · ${many(d.props?.length ?? 0, 'prop')}`,
  },
  {
    kind: 'tether-map',
    label: 'arena',
    folder: 'Worlds',
    extension: 'tether.json',
    check: (data) => void parseMap(data),
    describe: (d: { assault?: unknown; boxes: unknown[] }) => `TETHER · ${d.assault ? 'attack / defend' : 'team deathmatch'} · ${many(d.boxes.length, 'box', 'boxes')}`,
  },
  {
    // The designer's session: an arena still being built, which the game would refuse.
    kind: 'tether-session',
    label: 'unfinished arena',
    folder: 'Worlds',
    extension: 'tether-draft.json',
    check: (data) => void buildMap(upgradeDoc(structuredClone(data) as EditorDoc)),
    describe: (d: { boxes: unknown[] }) => `TETHER · unfinished · ${many(d.boxes.length, 'box', 'boxes')}`,
  },
];
