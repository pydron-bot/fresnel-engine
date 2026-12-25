import { sampleSequence } from '../../../src/experimental/directorSequence';
import { refuseNewer } from '../../../src/experimental/formatVersion';
import { sampleSound } from '../../../src/experimental/directorSound';
import type { DirectorMission, DirectorProject } from '../../../src/experimental/director';
import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { parseProjectRef, projectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import {
  packCampaign,
  checkCampaign,
  unpackCampaign,
  type CampaignProjectDocument,
} from '../../../src/experimental/projectPack';
import { projectPacker, projectUnpacker } from '../../../src/experimental/projectEmbeds';
import type { GameProject, ProjectDraft } from '../../../src/experimental/projectStore';
import { tileAt } from '../../../src/experimental/worldTiles';
import { nodes, type Layout, type Item } from '../shell/document';

export type Setting = ProjectRef<'scene' | 'world' | 'entities'>;
export const settingVersion = (scene: Setting) => (parseProjectRef(scene)?.kind === 'scene' ? 1 : 2);

export type Mix = { music: number; effects: number; source: string };
export interface MissionFile {
  version: 1 | 2;
  scene: Setting;
  script: CampaignProjectDocument;
  mix: Mix;
}
export interface MissionData {
  scene: Setting;
  mission: DirectorMission;
  mix: Mix;
}
export const missionKind: ProjectDocumentKind = {
  kind: 'studio-mission',
  label: 'mission',
  folder: 'Missions',
  extension: 'mission.json',
  check(value) {
    const file = value as MissionFile;
    const kind = parseProjectRef(file?.scene)?.kind;
    refuseNewer('mission', file?.version, kind === 'world' || kind === 'entities' ? 2 : 1);
    if (
      !(file?.version === 1
        ? kind === 'scene'
        : file?.version === 2 && (kind === 'entities' || kind === 'world')) ||
      file.script?.missions?.length !== 1 ||
      file.script.map !== undefined
    )
      throw Error('Choose one Studio scene and one mission.');
    checkCampaign(file.script);
    const { music, effects, source } = file.mix;
    if (![music, effects].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) || typeof source !== 'string')
      throw Error('Choose mixer levels between 0 and 100%.');
    const actors = file.script.missions[0].sequence?.actors ?? [];
    if (new Set(actors.map((a) => a.name)).size !== actors.length)
      throw Error('Give each cast member a different name.');
    if (source && !actors.some((a) => a.name === source))
      throw Error('Select an existing actor as the sound source.');
  },
  describe: (file: MissionFile) =>
    file.script.missions[0].goals.length + (file.script.missions[0].goals.length === 1 ? ' objective · ' : ' objectives · ') + file.script.missions[0].title,
};
export function checkRoute(m: DirectorMission, scene: Layout) {
  const driving = nodes(scene).some((n: Item) => !n.parent && n.drive);
  for (const goal of m.goals) {
    if (goal.kind === 'escape') throw Error('Use the Curbside editor for police escapes.');
    if (driving ? goal.kind === 'walk' : ['drive', 'stop'].includes(goal.kind))
      throw Error('Change the action of “' + goal.label + '” to suit the scene.');
    if ('tiles' in scene) {
      const [x, z] = tileAt(goal.x, goal.z);
      if (!scene.tiles.some((t) => t.x === x && t.z === z))
        throw Error('Move “' + goal.label + '” onto a tile in this world.');
    } else if (
      !driving &&
      Math.hypot(Math.max(0, Math.abs(goal.x) - 19.72), Math.max(0, Math.abs(goal.z) - 19.72)) > goal.radius
    )
      throw Error('Move “' + goal.label + '” inside the walking area.');
  }
}
export function sampleMission(
  sceneId: string,
  scene: Layout,
  kind: 'scene' | 'world' | 'entities' = 'scene',
): MissionData {
  const car = nodes(scene).find((n: Item) => !n.parent && n.drive);
  const [x, z] = car ? [car.position[0], car.position[2]] : (scene.spawn ?? [0, 5]);
  const direction = !car && z < 0 ? 1 : -1;
  const sequence = sampleSequence(x, z + direction * 5);
  sequence.actors[0].name = 'Guide';
  // Park beside the route so both a walker and a car can pass the last shot.
  for (const key of sequence.actors[1].keys) key.x = x + (car ? 3.5 : 1.85);
  const mission: DirectorMission = {
    id: 'signal',
    title: 'Last signal',
    seconds: 90,
    reward: 250,
    failOnWreck: false,
    goals: ['Meet the guide', 'Reach the relay'].map((label, i) => ({
      label,
      kind: car ? 'drive' : 'walk',
      x,
      z: z + direction * (i ? 13 : 5),
      radius: 2,
      hold: 0,
    })),
    sequence,
    sound: sampleSound(),
    story: [
      {
        speaker: 'Guide',
        line: 'The relay is down. Stop here for directions or go straight to the tower.',
        choices: [
          { text: 'Meet the guide', next: null, start: 0 },
          { text: 'Straight to the relay', next: null, start: 1 },
        ],
      },
    ],
  };
  return { scene: projectRef(kind, sceneId), mission, mix: { music: 0.45, effects: 0.8, source: 'Guide' } };
}
export async function packMission(d: ProjectDraft, data: MissionData): Promise<MissionFile> {
  const script: DirectorProject = { version: 1, title: data.mission.title, missions: [data.mission] };
  return {
    version: settingVersion(data.scene),
    scene: data.scene,
    mix: data.mix,
    script: await packCampaign(script, undefined, projectPacker(d)),
  };
}
export async function readMission(project: GameProject, id: string): Promise<MissionData> {
  const file = await project.read<MissionFile>(id);
  missionKind.check(file);
  const script = await unpackCampaign(file.script, projectUnpacker(project));
  return { scene: file.scene, mix: file.mix, mission: script.missions[0] };
}
