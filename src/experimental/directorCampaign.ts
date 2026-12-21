import type { DirectorProject, DirectorMission, DirectorRun } from './director';
export interface DirectorProgress {
  completed: string[];
  checkpoint?: { id: string; index: number; elapsed: number };
}
export function unlocked(mission: DirectorMission, progress: DirectorProgress) {
  return (mission.requires ?? []).every((id) => progress.completed.includes(id));
}
export function validateCampaign(project: DirectorProject) {
  const reachable: DirectorProgress = { completed: [] };
  for (const m of project.missions) {
    const req = m.requires;
    if (
      req !== undefined &&
      (!Array.isArray(req) ||
        req.length > 63 ||
        req.some((s) => typeof s !== 'string') ||
        new Set(req).size !== req.length)
    )
      throw Error('Invalid prerequisites.');
  }
  for (let i = 0; i < project.missions.length; i++) {
    const next = project.missions.find((m) => !reachable.completed.includes(m.id) && unlocked(m, reachable));
    if (!next) throw Error('Missing prerequisite or circular mission dependency.');
    reachable.completed.push(next.id);
  }
}
/** Saves for a changed script are kept separate so old decisions cannot unlock a rewritten route. */
export function directorProgressKey(p: DirectorProject, world: string) {
  let sum = 2166136261;
  const text = JSON.stringify(p);
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 16777619);
  return 'director:progress:1:' + world + ':' + (sum >>> 0).toString(36);
}
export function readDirectorProgress(project: DirectorProject, source: string | null): DirectorProgress {
  const empty = (): DirectorProgress => ({ completed: [] });
  if (!source || source.length > 8000) return empty();
  try {
    const data: DirectorProgress = JSON.parse(source);
    const done = empty();
    if (!Array.isArray(data.completed) || data.completed.length > project.missions.length) return empty();
    for (const id of data.completed) {
      const mission = project.missions.find((m) => m.id === id);
      if (!mission || done.completed.includes(id) || !unlocked(mission, done)) return empty();
      done.completed.push(id);
    }
    const c = data.checkpoint;
    if (c) {
      const m = project.missions.find((m) => m.id === c.id);
      if (
        m &&
        unlocked(m, done) &&
        !done.completed.includes(m.id) &&
        Number.isSafeInteger(c.index) &&
        c.index >= 0 &&
        c.index < m.goals.length &&
        Number.isFinite(c.elapsed) &&
        c.elapsed >= 0 &&
        (!m.seconds || c.elapsed < m.seconds)
      )
        done.checkpoint = { id: m.id, index: c.index, elapsed: c.elapsed };
    }
    return done;
  } catch {
    return empty();
  }
}
export function recordDirectorProgress(progress: DirectorProgress, run: DirectorRun): DirectorProgress {
  const m = run.mission;
  if (!unlocked(m, progress) || progress.completed.includes(m.id) || run.failure) return progress;
  if (run.complete) return { completed: [...progress.completed, m.id] };
  return { completed: progress.completed, checkpoint: { id: m.id, index: run.index, elapsed: run.elapsed } };
}
