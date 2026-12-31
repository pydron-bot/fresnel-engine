import { gameKind } from '../game/book';
/** What a Studio project can hold, and what the two games bring to it. */
import { deskKind } from '../desk/document';
import { gameKinds } from './gameKinds';
import { logicKind } from '../logic/graph';
import { behaviorKind } from '../behavior/document';
import { motionKind } from '../motion/document';
import { modelSetupKind } from '../../../src/experimental/imports';
import { libraryKind } from '../team/catalog';
import { storyKind } from '../mission/story';
import { missionKind } from '../mission/document';
import { studioTypes, studioExtensions } from './components';
import { entitiesKind, hudKind, ProjectKinds, ProjectStore, type ProjectBackend, type ProjectDocumentKind } from 'fresnel-engine/experimental';
import { isPlaceId } from '../../curbside-city/places/ids';
import { placeFor } from '../../curbside-city/places/index';
import curbside from '../../curbside-city/release.json';
import tether from '../../tethered/release.json';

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
export const workspaceStore = (backend: ProjectBackend) => studioStore(backend, deskKind, gameKind, hudKind, motionKind, logicKind, behaviorKind, modelSetupKind, missionKind, storyKind, libraryKind, entitiesKind(studioTypes), ...studioExtensions.map((e) => e.document));
