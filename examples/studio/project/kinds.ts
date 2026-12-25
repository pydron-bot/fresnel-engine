/** What the two games add to a project: the kinds of document they own, and what they bring themselves. */
import { motionKind } from '../motion/document';
import { modelSetupKind } from '../../../src/experimental/imports';
import { libraryKind } from '../team/catalog';
import { missionKind } from '../mission/document';
import { studioTypes, studioExtensions } from './components';
import { entitiesKind, hudKind, ProjectKinds, ProjectStore, type ProjectBackend, type ProjectDocumentKind } from 'fresnel-engine/experimental';
import { isPlaceId } from '../../curbside-city/places/ids';
import { placeFor } from '../../curbside-city/places/index';
import curbside from '../../curbside-city/release.json';
import { readMap } from '../../curbside-city/workshop/roads';
import { buildMap, upgradeDoc, type EditorDoc } from '../../tethered/src/editor/doc.ts';
import { parseMap } from '../../tethered/src/sim/mapio.ts';
import tether from '../../tethered/release.json';

const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;
export const gameKinds: ProjectDocumentKind[] = [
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
/** The game a kind of document needs. */
export const gameOf: Record<string, 'curbside' | 'tether'> = { 'curbside-map': 'curbside', campaign: 'curbside', 'tether-map': 'tether', 'tether-session': 'tether' };

export const studioStore = (backend: ProjectBackend, ...extensions: ProjectDocumentKind[]) =>
  new ProjectStore(backend, {
    kinds: new ProjectKinds().with(...gameKinds, ...extensions),
    dependencies: {
      curbside: { version: curbside.version, name: (kind, name) => (kind === 'curbside-map' && isPlaceId(name) ? placeFor(name).names.full : undefined) },
      tether: { version: tether.version, name: () => undefined },
    },
  });

/** Home, project files and the workspace must agree on every optional editor extension. */
export const workspaceStore = (backend: ProjectBackend) => studioStore(backend, hudKind, motionKind, modelSetupKind, missionKind, libraryKind, entitiesKind(studioTypes), ...studioExtensions.map((e) => e.document));
