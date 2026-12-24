import { refuseNewer } from './formatVersion';
import { validateCampaign } from './directorCampaign';
import { validateSound, type DirectorSound } from './directorSound';
import { validateSequence, type DirectorSequence } from './directorSequence';
import { validateStory, type DirectorLine } from './directorStory';
/** Units are metres and seconds. The host supplies its own simulation clock. */
export interface DirectorGoal {
  label: string;
  kind: 'reach' | 'drive' | 'walk' | 'stop' | 'escape';
  x: number;
  z: number;
  radius: number;
  hold: number;
}
export interface DirectorMission {
  id: string;
  title: string;
  reward: number;
  seconds: number;
  failOnWreck: boolean;
  goals: DirectorGoal[];
  sound?: DirectorSound;
  sequence?: DirectorSequence;
  requires?: string[];
  story?: DirectorLine[];
}
export interface DirectorProject {
  version: 1;
  title: string;
  missions: DirectorMission[];
}
export function directorText(v: unknown, limit = 96): asserts v is string {
  if (typeof v !== 'string' || !v.trim() || v.length > limit) throw Error('Use 1–' + limit + ' characters.');
}
function range(n: number, max: number, min = 0) {
  if (!Number.isFinite(n) || n < min || n > max)
    throw Error('Expected a number between ' + min + ' and ' + max + '.');
}
export function readDirector(json: string): DirectorProject {
  if (json.length > 3_000_000) throw Error('Director project exceeds 3 million characters.');
  const p: DirectorProject = JSON.parse(json);
  refuseNewer('Director project', p?.version, 1);
  if (p?.version !== 1 || !Array.isArray(p.missions) || !p.missions.length || p.missions.length > 64)
    throw Error('Expected a Director project with 1–64 missions.');
  directorText(p.title);
  const ids = new Set<string>();
  for (const m of p.missions) {
    directorText(m.title);
    directorText(m.id, 48);
    if (!/^[a-z0-9-]+$/i.test(m.id) || ids.has(m.id)) throw Error('Invalid or repeated mission ID.');
    ids.add(m.id);
    range(m.reward, 1e6);
    range(m.seconds, 3600);
    if (
      !Number.isInteger(m.reward) ||
      typeof m.failOnWreck !== 'boolean' ||
      !Array.isArray(m.goals) ||
      m.goals.length < 1 ||
      m.goals.length > 48
    )
      throw Error('Use a whole reward and 1–48 objectives.');
    if (m.sound !== undefined) validateSound(m.sound);
    if (m.sequence !== undefined) validateSequence(m.sequence);
    if (m.story !== undefined) validateStory(m.story, m.goals.length);
    for (const g of m.goals) {
      directorText(g.label, 140);
      if (!['reach', 'drive', 'walk', 'stop', 'escape'].includes(g.kind)) throw Error('Unknown objective.');
      range(g.x, 100000, -100000);
      range(g.z, 100000, -100000);
      range(g.radius, 500, 1);
      range(g.hold, 120);
    }
  }
  validateCampaign(p);
  return p;
}
export interface DirectorFrame {
  x: number;
  z: number;
  driving: boolean;
  speed: number;
  stars: number;
  wrecked: boolean;
  dead: boolean;
}
export class DirectorRun {
  index = 0;
  elapsed = 0;
  held = 0;
  failure = '';
  constructor(readonly mission: DirectorMission) {}
  get goal() {
    return this.mission.goals[this.index] as DirectorGoal | undefined;
  }
  get complete() {
    return !this.goal && !this.failure;
  }
  get reward() {
    return this.complete ? this.mission.reward : 0;
  }
  get remaining() {
    return this.mission.seconds ? Math.max(0, this.mission.seconds - this.elapsed) : Infinity;
  }
  step(dt: number, f: DirectorFrame) {
    const g = this.goal;
    if (!g || this.failure || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsed += dt;
    if (f.dead) this.failure = 'Courier down';
    else if (f.wrecked && this.mission.failOnWreck) this.failure = 'Vehicle lost';
    else if (this.remaining <= 0) this.failure = 'Time expired';
    if (this.failure) return;
    const inside = Math.hypot(g.x - f.x, g.z - f.z) <= g.radius;
    const matches =
      g.kind === 'reach' ||
      (g.kind === 'walk' && !f.driving) ||
      (g.kind === 'drive' && f.driving) ||
      (g.kind === 'stop' && f.driving && Math.abs(f.speed) < 0.8) ||
      (g.kind === 'escape' && f.stars === 0);
    if (!inside || !matches) {
      this.held = 0;
      return;
    }
    this.held += dt;
    if (this.held + 1e-8 >= g.hold) {
      this.index++;
      this.held = 0;
    }
  }
}
