import { gameScore } from './score';
import { generate, readTown, type Town, type House } from '../towns/plan';
import { readFire } from '../effects/model';
import type { EffectFile } from '../../../src/experimental/effects/format';
import { parseProjectRef, projectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import type { GameProject } from '../../../src/experimental/projectStore';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { TUNABLES } from '../../tethered/src/sim/tuning';
import { parseMap } from '../../tethered/src/sim/mapio';
import { readMap } from '../../curbside-city/workshop/roads';
import { checkModels, placeModel, townModel, type ModelTown } from '../townModels';

export const kind = 'studio-game';
export type Family = 'curbside' | 'tether';
export const mapKind = (family: Family) => (family === 'curbside' ? 'curbside-map' : 'tether-map');
export interface End {
  town: ProjectRef;
  node: string;
}
export interface Setting {
  version: 1;
  soundtrack?: ProjectRef;
  designs?: { town: ProjectRef; design: Town }[];
  effects?: { town: ProjectRef; x: number; z: number; effect: EffectFile }[];
  family: Family;
  title: string;
  first: ProjectRef;
  roads: [End, End][];
  props: {
    town: ProjectRef;
    model: ProjectRef;
    x: number;
    z: number;
    heading: number;
    scale: number;
    solid: boolean;
  }[];
  weapons: Record<string, number>;
}
export const knobs = TUNABLES.filter(
  (t) =>
    (t.group === 'weapons' ||
      /^(carbine|scatter|hydra|pistol|smg|rail|mortar|blade)\.(damage|refire|range|speed|spread)$/.test(
        t.path,
      )) &&
    t.def > 0,
);
export function validateGame(s: Setting) {
  if (!s || s.version !== 1 || !['curbside', 'tether'].includes(s.family))
    throw Error('Unknown game settings version.');
  if (typeof s.title !== 'string' || !s.title.trim() || s.title.length > 80)
    throw Error('Give your game a title of up to 80 characters.');
  const requireRef = (ref: unknown, kind: string) => {
    const target = parseProjectRef(ref);
    if (!target || target.kind !== kind || target.dependency)
      throw Error('Choose a ' + kind + ' in this project.');
  };
  requireRef(s.first, mapKind(s.family));
  if (
    !Array.isArray(s.roads) ||
    !Array.isArray(s.props) ||
    !s.weapons ||
    typeof s.weapons !== 'object' ||
    Array.isArray(s.weapons)
  )
    throw Error('Incomplete game settings.');
  if (s.family === 'tether' && (s.roads.length || s.props.length))
    throw Error('Roads and town models need a Curbside project.');
  if (s.soundtrack !== undefined) {
    const a = parseProjectRef(s.soundtrack);
    if (!a || a.dependency || !['audio', 'music', 'studio-mix'].includes(a.kind))
      throw Error('Choose a track or a mix in this project.');
  }
  for (const values of [s.designs, s.effects]) {
    if (
      values !== undefined &&
      (!Array.isArray(values) || values.length > 256 || (s.family !== 'curbside' && values.length))
    )
      throw Error('Choose up to 256 town additions.');
  }
  const designed = new Set<string>();
  for (const d of s.designs ?? []) {
    requireRef(d.town, 'curbside-map');
    if (designed.has(d.town)) throw Error('Only one design can belong to a town.');
    designed.add(d.town);
    readTown(JSON.stringify(d.design));
  }
  for (const e of s.effects ?? []) {
    requireRef(e.town, 'curbside-map');
    if (![e.x, e.z].every(Number.isFinite) || Math.max(Math.abs(e.x), Math.abs(e.z)) > 10000)
      throw Error('Choose a position near the town.');
    readFire(e.effect);
  }
  const used = new Set<string>();
  for (const pair of s.roads) {
    if (!Array.isArray(pair) || pair.length !== 2 || pair[0].town === pair[1].town)
      throw Error('Connect two different towns.');
    for (const e of pair) {
      requireRef(e.town, 'curbside-map');
      if (typeof e.node !== 'string' || !e.node) throw Error('Choose a junction at each end.');
      const key = e.town + ' / ' + e.node;
      if (used.has(key)) throw Error('A road already uses this exit. Choose another junction.');
      used.add(key);
    }
  }
  for (const p of s.props) {
    requireRef(p.town, 'curbside-map');
    requireRef(p.model, 'model');
    if (
      ![p.x, p.z, p.heading, p.scale].every(Number.isFinite) ||
      typeof p.solid !== 'boolean' ||
      p.scale < 0.01 ||
      p.scale > 100 ||
      Math.max(Math.abs(p.x), Math.abs(p.z)) > 10000
    )
      throw Error('Check the position and use a scale from 0.01 to 100.');
  }
  for (const [path, v] of Object.entries(s.weapons)) {
    const spec = knobs.find((t) => t.path === path);
    if (
      s.family !== 'tether' ||
      !spec ||
      !Number.isFinite(v) ||
      v <= 0 ||
      v > spec.max ||
      (Number.isInteger(spec.def) && !Number.isInteger(v))
    )
      throw Error('Choose a positive ' + path + ' up to ' + (spec?.max ?? 'the weapon limit') + '.');
  }
}
export const gameKind: ProjectDocumentKind = {
  kind,
  label: 'game',
  folder: 'Games',
  extension: 'game.json',
  check(data) {
    validateGame(data as Setting);
  },
  describe: (s: Setting) =>
    s.title + ' · ' + (s.family === 'curbside' ? s.roads.length + ' roads' : 'TETHER'),
};
export function mapsOf(p: GameProject, f: Family) {
  return Object.entries(p.manifest.documents)
    .filter(([, d]) => d.kind === mapKind(f))
    .map(([id, d]) => ({ ref: projectRef(d.kind, id), name: d.name, id }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
export interface Menu {
  soundtrack?: boolean;
  title: string;
  family: Family;
  first: number;
  names: string[];
  save: string;
  weapons: Record<string, number>;
}
export interface Exit {
  road: number;
  x: number;
  z: number;
  heading: number;
  to: number;
}
export interface Level {
  map: unknown;
  exits: Exit[];
  rooms?: House[];
  effects?: { x: number; z: number; effect: EffectFile }[];
}
export function campaign(project: GameProject, s: Setting) {
  validateGame(s);
  const maps = mapsOf(project, s.family);
  const index = (ref: ProjectRef) => {
    const n = maps.findIndex((m) => m.ref === ref);
    if (n < 0) throw Error('A level was removed. Repair the game settings first.');
    return n;
  };
  const menu: Menu = {
    ...(s.soundtrack ? { soundtrack: true } : {}),
    title: s.title,
    family: s.family,
    first: index(s.first),
    names: maps.map((m) => m.name),
    save: project.id,
    weapons: s.weapons,
  };
  for (const road of s.roads) for (const e of road) index(e.town);
  for (const p of [...s.props, ...(s.designs ?? []), ...(s.effects ?? [])]) index(p.town);
  async function level(n: number): Promise<Level> {
    const doc = maps[n];
    if (!doc) throw Error('Unknown level.');
    if (s.family === 'tether') {
      const map = await project.read(doc.id);
      parseMap(map);
      return { map, exits: [] };
    }
    const map = structuredClone(await project.read<ModelTown>(doc.id));
    readMap(JSON.stringify(map));
    const exits: Exit[] = [];
    for (const [road, pair] of s.roads.entries())
      for (const [i, from] of pair.entries()) {
        if (from.town !== doc.ref) continue;
        const node = map.roads.nodes.find((p) => p.id === from.node);
        const edge = map.roads.edges.find(
          (e) =>
            (!e.access || String(e.access) === 'open') &&
            ((e.a === from.node && e.lanes[0]) || (e.b === from.node && e.lanes[1])),
        );
        if (!node || !edge) throw Error(doc.name + ' needs an open road from ' + from.node + '.');
        const end = map.roads.nodes.find((p) => p.id === (edge.a === from.node ? edge.b : edge.a))!;
        const path = edge.via ?? [];
        const [x, z] = (edge.a === from.node ? path[0] : path.at(-1)) ?? [end.x, end.z];
        exits.push({
          road,
          x: node.x,
          z: node.z,
          heading: Math.atan2(x - node.x, z - node.z),
          to: index(pair[1 - i].town),
        });
      }
    for (const p of s.props.filter((p) => p.town === doc.ref)) {
      const id = parseProjectRef(p.model)!.id;
      const asset = project.manifest.assets[id];
      if (!asset || asset.kind !== 'model') throw Error('Restore the missing model in ' + doc.name + '.');
      const model = townModel(asset.name, await project.asset(id));
      placeModel(map, model, p.x, p.z);
      Object.assign(map.townModels!.at(-1)!, { heading: p.heading, scale: p.scale, solid: p.solid });
    }
    checkModels(map);
    const design = s.designs?.find((d) => d.town === doc.ref)?.design;
    const rooms = design
      ? generate(design)
          .houses.filter((h) => h.room && map.lots.some((l) => l.id === h.id))
          .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
      : [];
    const effects =
      s.effects?.filter((e) => e.town === doc.ref).map(({ x, z, effect }) => ({ x, z, effect })) ?? [];
    return { map, exits, ...(rooms.length ? { rooms } : {}), ...(effects.length ? { effects } : {}) };
  }
  return { menu, level, score: () => gameScore(project, s.soundtrack!) };
}
