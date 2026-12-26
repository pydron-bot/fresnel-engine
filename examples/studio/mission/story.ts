import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { parseProjectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import { refuseNewer } from '../../../src/experimental/formatVersion';
import type { Setting, Mix } from './document';
import type { MotionFile } from '../motion/document';
import type { DirectorMission } from '../../../src/experimental/director';

export type MissionRef = ProjectRef<'studio-mission'>;
export interface Chapter {
  mission: MissionRef;
  next: MissionRef | null;
  when?: { test: 'reply' | 'seconds' | 'reward'; value: number; then: MissionRef | null };
}
export interface StoryFile {
  version: 1;
  scene: Setting;
  chapters: Chapter[];
  guide?: { graph: ProjectRef<'motion'>; name: string; wait: number };
}
export interface StoryGame {
  chapters: (Chapter & { script: DirectorMission; mix: Mix })[];
  guide?: { graph: MotionFile; name: string; wait: number };
}

/** Apply the same link checks during team review and publish. */
export function checkChapter(story: StoryFile, c: Chapter, file: import('./document').MissionFile) {
  if (file.scene !== story.scene) throw Error('Choose missions set in the same scene or world.');
  const mission = file.script.missions[0];
  const w = c.when;
  if (w?.test === 'reply' && !mission.story?.some((line) => line.choices[w.value - 1]?.next === null))
    throw Error('Choose an exit reply in “' + mission.title + '”.');
}

const count = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);
export const storyKind: ProjectDocumentKind = {
  kind: 'studio-story',
  label: 'story',
  folder: 'Stories',
  extension: 'story.json',
  check(value) {
    const f = value as StoryFile;
    refuseNewer('story', f?.version, 1);
    if (
      f?.version !== 1 ||
      !['world', 'scene', 'entities'].includes(parseProjectRef(f.scene)?.kind ?? '') ||
      !Array.isArray(f.chapters) ||
      !f.chapters.length ||
      f.chapters.length > 64
    )
      throw Error('Choose one setting and 1–64 missions.');
    const guide = f.guide;
    if (
      guide !== undefined &&
      (parseProjectRef(guide?.graph)?.kind !== 'motion' ||
        typeof guide.name !== 'string' ||
        !guide.name.trim() ||
        guide.name.length > 48 ||
        !Number.isFinite(guide.wait) ||
        guide.wait < 2 ||
        guide.wait > 15)
    )
      throw Error('Give the guide a name, a motion graph and a waiting distance of 2–15 metres.');
    const order = f.chapters.map((c) => c?.mission);
    if (new Set(order).size !== order.length) throw Error('Use each mission once.');
    const seen = new Set([order[0]]);
    for (const [i, c] of f.chapters.entries()) {
      if (parseProjectRef(c?.mission)?.kind !== 'studio-mission')
        throw Error('Choose a mission for chapter ' + (i + 1) + '.');
      if (!seen.has(c.mission)) throw Error('No route reaches chapter ' + (i + 1) + '.');
      const link = (to: MissionRef | null) => {
        if (to === null) return;
        if (order.indexOf(to) <= i) throw Error('Choose a later mission or End in chapter ' + (i + 1) + '.');
        seen.add(to);
      };
      link(c.next);
      const w = c.when;
      if (w !== undefined) {
        if (
          !['reply', 'seconds', 'reward'].includes(w?.test) ||
          !Number.isFinite(w.value) ||
          w.value < 0 ||
          (w.test === 'reply' && (!Number.isInteger(w.value) || w.value < 1)) ||
          w.then === c.next
        )
          throw Error('Check the condition and choose two different destinations in chapter ' + (i + 1) + '.');
        link(w.then);
      }
    }
  },
  describe: (f: StoryFile) =>
    count(f.chapters.length, 'mission', 'missions') + ' · ' + count(f.chapters.filter((c) => c.when).length, 'branch', 'branches'),
};
