import {targets,type Stages} from '../logic/session';
import { isUniform } from '../guards/styles';
import { checkFigure } from '../guards/figure';
import { extractGlbMetadata } from '../../../src/experimental/assetMetadata';
import { checkGuards } from '../guards/simulation';
import {parseGlb} from '../../../src/experimental/glb';
import { bind } from '../behavior/bind';
import type { LogicFile } from '../logic/graph';
import type { BehaviorFile } from '../behavior/document';
import { logicKind } from '../logic/graph';
import { behaviorKind } from '../behavior/document';
import { motionKind } from '../motion/document';
import { prepareModel, setups } from '../motion/models';
import type { MusicDef } from '../../../src/audio/musicTypes';
import { canonicalJson, hashText } from '../../../src/experimental/canonicalJson';
import {
  EntityResolver,
  readEntities,
  type ComponentTypes,
  type EntitiesDocument,
} from '../../../src/experimental/components';
import {
  findProjectRefs,
  parseProjectRef,
  projectRef,
  type ProjectRef,
} from '../../../src/experimental/projectManifest';
import { ProjectKinds, hudKind } from '../../../src/experimental/projectKinds';
import type { ProjectContents } from '../../../src/experimental/projectStore';
import { encodeAsset, sha256Hex } from '../../../src/experimental/worldAssets';
import type { HudDocument } from '../../../src/ui/hudLayout';
import type { Extension } from '../project/extensions';
import { studioTypes } from '../project/components';
import { nodes, saved, spec, type Layout } from '../shell/document';
import { entityLayout } from '../shell/entityLayout';

import { checkChapter,storyKind,type StoryFile,type StoryGame } from '../mission/story';
import { checkRoute, missionKind, type MissionFile } from '../mission/document';
import type { MissionGame } from '../mission/session';
import { unpackCampaign } from '../../../src/experimental/projectPack';

export interface Game {
  behaviors?: boolean;
  stages?:Stages;
  first?:string;
  mission?: MissionGame;
  name: string;
  layout: Layout;
  hud?: HudDocument;
  music?: MusicDef;
  models: Record<string, { name: string; bytes: string }>;
}
export class PublishError extends Error {
  constructor(
    message: string,
    readonly document?: string,
    readonly missing?: ProjectRef,
  ) {
    super(message);
  }
}
export const playable = ['scene', 'world', 'entities', missionKind.kind, storyKind.kind];
const kinds = new ProjectKinds().with(hudKind, missionKind, storyKind, motionKind, logicKind, behaviorKind);

/** Models and recordings together, in bytes. They travel inside the page as text, and a browser can't open one much longer. */
const GAME_LIMIT = 200 << 20;

/** Traverse a single immutable snapshot. Resolve instances once, leaving no editor or history data in the game. */
export async function prepareGame(source: ProjectContents, types: ComponentTypes = studioTypes, includeSource=false) {
  const { manifest: m } = source;
  const start = parseProjectRef(m.entry);
  if (!start || !playable.includes(start.kind))
    throw new PublishError(
      'Choose a scene, world, mission or component scene as the start of the game.',
      start?.id,
    );
  const pending = new Map<ProjectRef, string | undefined>([[m.entry!, undefined]]);
  const documents = new Map<string, unknown>();
  const recordings = new Map<ProjectRef, { name: string; data: ArrayBuffer }>();
  const hashes = new Map<string, string>();
  const entities = new Map<string, EntitiesDocument>();
  let hasTrees=false;
  const figureModels = new Set<string>();
  const modelClips = new Map<string, ReturnType<typeof extractGlbMetadata>['animations']>();
  const models: Game['models'] = Object.create(null);
  const used: { name: string; bytes: number }[] = [];
  const setupFiles = await setups(source);
  let heavy = 0;
  for (const [ref, from] of pending) {
    const { id, kind, dependency } = parseProjectRef(ref)!;
    const record = m.documents[id] ?? m.assets[id];
    if (dependency || !record || record.kind !== kind) {
      const owner = from ? '“' + m.documents[from].name + '”' : 'The start of the game';
      throw new PublishError(
        owner + ' needs a ' + kind + ' that is missing. Repair the link or choose another start.',
        from,
        ref,
      );
    }
    try {
      hashes.set(ref, record.hash);
      if (kind === 'model' || kind === 'audio') {
        heavy += m.assets[id].bytes;
        if (heavy > GAME_LIMIT) throw Error('With it, the models and recordings come to more than 200 MB, the most one game can hold. Use smaller ones.');
        const data = await source.asset(id);
        if ((await sha256Hex(data)) !== record.hash) throw Error('The asset changed. Check it and try again.');
        kinds.assets.get(kind)!.check!(data);
        if (kind === 'audio') recordings.set(ref, { name: record.name, data });
        else {
          const file = setupFiles.get(ref);
          const glb = await prepareModel(data, file);
          if (figureModels.has(ref)) modelClips.set(ref, extractGlbMetadata(glb).animations);
          heavy += glb.byteLength - data.byteLength;
          if (heavy > GAME_LIMIT) throw Error('The built models and recordings exceed 200 MB.');
          if (!hasTrees) {
            const tree = (parseGlb(glb).doc.asset as {extras?: {fresnelTree?: {fixedDetail?: boolean}}})?.extras?.fresnelTree;
            hasTrees = !!tree && tree.fixedDetail !== true;
          }
          models[ref] = { name: record.name, bytes: encodeAsset(glb) };
          if (file) {
            used.push({ name: m.documents[file.id].path, bytes: new TextEncoder().encode(await source.text(file.id)).length });
            hashes.set(projectRef('model-setup', file.id), file.hash);
          }
        }
        used.push({ name: record.path, bytes: data.byteLength });
        continue;
      }
      const text = await source.text(id);
      if ((await hashText(text)) !== record.hash) throw Error('The document changed. Check it and try again.');
      const data = JSON.parse(text);
      if (kind === 'entities') entities.set(id, readEntities(data, types));
      else {
        if (!['scene', 'world', 'music', 'hud', 'motion', 'behavior', 'logic', missionKind.kind, storyKind.kind].includes(kind))
          throw Error('This file needs its own game player.');
        kinds.documents.get(kind)!.check(data);
      }
      documents.set(ref, data);
      used.push({ name: record.path, bytes: new TextEncoder().encode(text).length });
      if (kind === 'scene') for (const n of nodes(data as Layout)) if (n.figure) figureModels.add(n.figure.model);
      for (const found of findProjectRefs(data)) if (!pending.has(found.ref)) pending.set(found.ref, id);
    } catch (e) {
      throw new PublishError('Check “' + record.name + '”. ' + (e as Error).message, m.documents[id] ? id : from);
    }
  }
  const overrides = new Map<string, unknown>();
  let layout: Layout;
  const file = start.kind === missionKind.kind ? (documents.get(m.entry!) as MissionFile) : undefined;
  const story=start.kind===storyKind.kind?documents.get(m.entry!) as StoryFile:undefined;
  const setting=story?.scene??file?.scene??m.entry!;
  const location=parseProjectRef(setting)!;
  async function componentScene(id:string){
    const resolved = new EntityResolver((id) => entities.get(id), types).resolve(id);
    const problem = resolved.issues[0];
    if (problem)
      throw new PublishError(
        'Repair “' +
          m.documents[problem.document]?.name +
          '” at ' +
          problem.at +
          ' (' +
          problem.kind.replaceAll('-', ' ') +
          '). Check installed extensions and prefabs.',
        problem.document,
      );
    // The first root with a package component overrides that package’s project settings.
    for (const entity of resolved.entities)
      if (id===location.id && entity.parent === null)
        for (const [name, data] of Object.entries(entity.components))
          if (name.includes('/') && !overrides.has(name)) overrides.set(name, data);
    for (const entity of resolved.entities) {
      const { walker, prop } = entity.components;
      if (walker && !walker.graph) throw new PublishError('Choose a motion graph for ' + entity.name + '.', id);
      if (prop && !prop.model) throw new PublishError('Choose a model for ' + entity.name + '.', id);
      if (prop?.seat) {
        const setup=setupFiles.get(String(prop.model))?.setup;
        if(!setup || !Object.entries(setup.set.parts).some(([key,part])=>part.points?.seat&&!setup.parts[key].gone))
          throw new PublishError('Set a seat point on the model for '+entity.name+'.',id);
      }
    }
    const layout = entityLayout(resolved, documents);
    try{
      checkGuards(nodes(layout));
      await bind(nodes(layout),resolved,m,async ref=>documents.get(ref) as BehaviorFile|LogicFile,includeSource);
    }catch(error){throw new PublishError((error as Error).message,id);}
    return layout;
  }
  layout=location.kind==='entities'?await componentScene(location.id):saved(documents.get(setting) as Layout);
  if (location.kind === 'scene') {
    try { checkGuards(nodes(layout)); }
    catch (error) { throw new PublishError((error as Error).message, location.id); }
  }
  // The manifest walk above already read and checked each reachable file and asset.
  // Resolve each level once, even for a round trip to the start.
  const stages:Stages=Object.create(null);
  const pendingStages=targets(layout);
  if(pendingStages.size && (file||story))throw new PublishError('Use a standalone component scene for level changes.',start.id);
  if(pendingStages.size){
    const driving=(l:Layout)=>nodes(l).some(n=>n.parent===null && n.drive);
    for(const ref of pendingStages){
      if(pendingStages.size>32)throw new PublishError('Use up to 32 linked scenes.',start.id);
      if(ref===setting)continue;
      const id=parseProjectRef(ref)!.id;
      const other=await componentScene(id);
      if(driving(other)!==driving(layout))throw new PublishError('Keep the same walking or driving controls across linked scenes.',id);
      for(const n of nodes(other))if(n.drive)spec(n.drive);
      stages[ref]={name:m.documents[id].name,layout:other};
      for(const next of targets(other))pendingStages.add(next);
    }
  }
  try {
    for (const item of nodes(layout)) {
      for (const part of Object.values(item.outfit ?? {}))
        if (part.model && !models[part.model]) throw Error('Repair the missing Dress model.');
      if (item.drive) spec(item.drive);
      if (item.figure) checkFigure(item.figure, modelClips.get(item.figure.model) ?? []);
    }
    if (layout.hud && parseProjectRef(layout.hud)?.kind !== 'hud') throw Error('Choose a valid interface.');
  } catch (e) {
    throw new PublishError((e as Error).message, start.id);
  }
  const resolveMusic = (value?: MusicDef) =>
    typeof value === 'string' ? (documents.get(value) as MusicDef) : value;
  const game: Omit<Game, 'models'> = {
    name: m.name,
    ...(pendingStages.size && {first:setting,stages}),
    ...(location.kind==='entities' && nodes(layout).some(n=>n.behavior||n.pickup) && {behaviors:true}),
    layout,
    hud: layout.hud ? (documents.get(layout.hud) as HudDocument) : undefined,
  };
  if ('tiles' in layout) {
    for (const tile of layout.tiles) if (tile.music) tile.music = resolveMusic(tile.music);
  } else {
    game.music = resolveMusic(layout.music);
    delete layout.music;
  }
  if (file || story) {
    try {
      const read = async (f: MissionFile) => {
        const { missions: [script] } = await unpackCampaign(f.script, {
          document: async (ref) => documents.get(ref),
          asset: async (ref) => recordings.get(ref)!,
        });
        checkRoute(script,layout);
        return {script,mix:f.mix};
      };
      let route:StoryGame|undefined;
      if(story){
        route={chapters:[]};
        for(const c of story.chapters){
          const linked=documents.get(c.mission) as MissionFile;
          checkChapter(story,c,linked);
          route.chapters.push({...c,...await read(linked)});
        }
        if(story.guide){
          const graph=documents.get(story.guide.graph) as import('../motion/document').MotionFile;
          if(typeof graph.params.speed!=='number')throw Error('Choose a guide graph with a numeric speed parameter.');
          route.guide={...story.guide,graph};
        }
      }
      const {script:mission,mix}=route?route.chapters[0]:await read(file!);
      const revision = await hashText(canonicalJson([m.id, m.entry, Object.fromEntries(hashes)]));
      game.mission = { slot: m.id + '/' + start.id, revision, mission, mix,...(route&&{story:route}) };
      // A standalone v2 mission may change the wording on a marker without moving it.
      // Keep every other dependency in the revision, including the world, scripts and dialogue.
      if (file?.version === 2) {
        const copy = structuredClone(file);
        for (const goal of copy.script.missions[0].goals) goal.label = '';
        hashes.set(m.entry!, await hashText(canonicalJson(copy)));
        game.mission.legacyRevision = revision;
        game.mission.revision = await hashText(canonicalJson([m.id, m.entry, Object.fromEntries(hashes)]));
      }
    } catch (e) {
      throw new PublishError((e as Error).message, start.id);
    }
  }
  delete layout.hud;
  // Stored project text and hand-edited folder JSON may use different key order or whitespace. Models are joined on
  // afterwards: they are most of the game, and their text needs no sorting and holds nothing to escape.
  const text = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');
  const shipped = Object.keys(models)
    .sort()
    .map((ref) => text(ref) + ':{"name":' + text(models[ref].name) + ',"bytes":"' + models[ref].bytes + '"}');
  const json = '{"models":{' + shipped.join() + '},' + text(JSON.parse(canonicalJson(game))).slice(1);
  return {
    json,
    hasBehaviors: !!game.behaviors,
    hasTrees,
    hasMission: !!game.mission,
    hasMotion: [layout,...Object.values(stages).map(s=>s.layout)].some(l=>nodes(l).some(n=>!!n.person || isUniform(n.guard?.uniform))),
    used,
    overrides,
    skipped: Object.keys(m.documents).length + Object.keys(m.assets).length - used.length,
  };
}

/** Settings are a dependency only when that package's preset is chosen. */
export async function extensionPreset(
  source: ProjectContents,
  game: Awaited<ReturnType<typeof prepareGame>>,
  item: Extension,
) {
  const value = game.overrides.get(item.type.name);
  if (value) return item.apply(value);
  const settings = Object.entries(source.manifest.documents).filter(([, d]) => d.kind === item.document.kind);
  if (!settings.length) return item.apply(item.defaults);
  const [id, d] = settings[0];
  if (settings.length > 1)
    throw new PublishError('Keep just one ' + item.title + ' settings file before publishing.', id);
  const text = await source.text(id);
  if ((await hashText(text)) !== d.hash) throw new PublishError('Settings changed during export. Try again.', id);
  try {
    const preset = item.apply(item.read(JSON.parse(text)));
    game.used.push({ name: d.path, bytes: new TextEncoder().encode(text).length });
    game.skipped--;
    return preset;
  } catch (e) {
    throw new PublishError('Check “' + d.name + '”. ' + (e as Error).message, id);
  }
}
