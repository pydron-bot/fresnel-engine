import { readMap } from '../../curbside-city/workshop/roads';
import { mapExtent, type MapFile } from '../../curbside-city/workshop/mapFile';
import { readDirector, type DirectorProject, type DirectorMission } from '../../../src/experimental/director';
import { refuseNewer } from '../../../src/experimental/formatVersion';
import { unusedLines } from '../../../src/experimental/directorStory';

export const maxBundleBytes = 8 * 1024 * 1024;
export interface DirectorBundle {
  format: 'fresnel-director';
  version: 1;
  project: DirectorProject;
  map: MapFile;
}
export function readBundle(text: string) {
  if (new TextEncoder().encode(text).length > maxBundleBytes) throw Error('Campaign exceeds 8 MiB.');
  const raw = JSON.parse(text);
  if (raw?.format === 'fresnel-director') refuseNewer('campaign', raw.version, 1);
  if (raw?.format !== 'fresnel-director' || raw.version !== 1)
    throw Error('Choose a version 1 .fdirector campaign.');
  const project = readDirector(JSON.stringify(raw.project));
  const streets = JSON.stringify(raw.map);
  readMap(streets);
  return { project, streets };
}
export function publishBundle(project: DirectorProject, streets: string) {
  const bundle: DirectorBundle = { format: 'fresnel-director', version: 1, project, map: JSON.parse(streets) };
  const text = JSON.stringify(bundle);
  readBundle(text);
  return text;
}
export function reviewDirector(p: DirectorProject, map: MapFile) {
  const bounds = mapExtent(map);
  const notes: { i: number; section: string; message: string }[] = [];
  p.missions.forEach((m, i) => {
    const warn = (section: string, message: string) => notes.push({ i, section, message });
    const lines = unusedLines(m.story ?? []);
    if (lines.length) warn('Story', 'Unlinked lines ' + lines.map((n) => n + 1).join(', '));
    if (m.sound?.cues.some((c) => c.at + c.duration > (m.sequence?.duration ?? 0)))
      warn('Sound', 'Cue outside opening');
    if (m.seconds && m.goals.reduce((t, g) => t + g.hold, 0) >= m.seconds)
      warn('Mission', 'Hold times use the entire clock on the full route');
    m.goals.forEach((g, j) => {
      if (g.x < bounds.minX || g.x > bounds.maxX || g.z < bounds.minZ || g.z > bounds.maxZ)
        warn('Mission', 'Objective ' + (j + 1) + ' is outside the map');
    });
  });
  return notes;
}

/** Preserve explicit branch destinations on reorder. Do not silently skip a different goal after removal. */
export function moveDirectorGoal(m: DirectorMission, from: number, to: number | null) {
  const order = m.goals.slice();
  const [moved] = m.goals.splice(from, 1);
  if (to !== null) m.goals.splice(to, 0, moved);
  for (const line of m.story ?? [])
    for (const c of line.choices)
      if (c.start !== undefined) {
        const index = m.goals.indexOf(order[c.start]);
        if (index < 0) throw Error('Change the Story reply that starts here before removing this objective.');
        c.start = index;
      }
}
