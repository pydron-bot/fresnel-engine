import type { MapJobDef, MapJobStep, StartAction } from '../curbside-city/missions';
import { CONTENT_LIMITS, type MapContent } from '../curbside-city/workshop/mapContent';
import type { Pt } from '../curbside-city/workshop/mapFile';
import type { Controls } from './curbsideStory';
import { jobStep, stepPoint } from './curbsideTasks';

export type Update = (change: (step: MapJobStep) => void) => void;
export type Place = (change: (step: MapJobStep, p: Pt) => void, hint: string) => void;
export function actors(job: MapJobDef, k = job.steps.length, done = false) {
  return job.steps
    .slice(0, k + 1)
    .flatMap((s, i) => [...(s.start ?? []), ...(i < k || done ? (s.done ?? []) : [])])
    .filter((a): a is StartAction & { tag: string } => !!a.tag && (a.do === 'spawnCar' || a.do === 'spawnPed'));
}
export function switchKind(job: MapJobDef, k: number, kind: MapJobStep['kind'], point: Pt) {
  const old = job.steps[k];
  if (old.kind === kind) return;
  const step = jobStep(
    kind,
    point,
    actors(job).map((a) => a.tag),
  );
  // Spawns can be referenced later. Keep scripts, failure rules and deadlines.
  if (old.start) step.start = [...old.start, ...(step.start ?? [])];
  if (old.done) step.done = old.done;
  if (old.fail) step.fail = old.fail;
  if (old.timer !== undefined) step.timer = old.timer;
  if (old.timeout) step.timeout = old.timeout;
  if (Array.isArray(old.points) && Array.isArray(step.points)) step.points = old.points;
  job.steps[k] = step;
}
export function destinations(c: MapContent, job: MapJobDef, k: number): Pt[] {
  const s = job.steps[k];
  if (Array.isArray(s.points)) return s.points;
  const p = stepPoint(c, s);
  if (p) return [p];
  const cast = actors(job, k);
  return (s.tags ?? (s.tag ? [s.tag] : [])).flatMap((tag) => {
    const a = cast.find((a) => a.tag === tag);
    const q = a && stepPoint(c, { kind: 'goto', ...a });
    return q ? [q] : [];
  });
}
export function positive(value: string, what: string) {
  if (!Number.isFinite(+value) || +value <= 0) throw Error(what + ' must be greater than zero.');
  return +value;
}
export function routeFields(
  points: Pt[],
  name: string,
  { button }: Controls,
  change: (fn: (route: Pt[]) => void) => void,
  place: (fn: (route: Pt[], p: Pt) => void, hint: string) => void,
  locate: (p: Pt) => void,
) {
  points.forEach(([x, z], i) => {
    button(name + ' ' + (i + 1) + ' · ' + Math.round(x) + ', ' + Math.round(z), () => locate([x, z]));
    button('Move ' + name + ' ' + (i + 1), () => place((r, p) => (r[i] = p), 'Tap the new location'));
    button('Remove ' + name + ' ' + (i + 1), () => change((r) => r.splice(i, 1))).disabled = points.length === 1;
  });
  button('Add ' + name, () => place((r, p) => r.push(p), 'Tap the next ' + name)).disabled =
    points.length >= CONTENT_LIMITS.racePoints;
}
export function objectiveFields(
  c: MapContent,
  i: number,
  k: number,
  update: Update,
  place: Place,
  locate: (p: Pt) => void,
  controls: Controls,
) {
  const { picker, button, field } = controls;
  const j = c.jobs[i],
    s = j.steps[k];
  const at = (d: MapContent) => d.jobs[i].steps[k];
  if (Array.isArray(s.points)) {
    const route = (s: MapJobStep) => s.points as Pt[];
    routeFields(
      s.points,
      s.kind === 'collect' ? 'parcel' : 'gate',
      controls,
      (fn) => update((s) => fn(route(s))),
      (fn, hint) => place((s, p) => fn(route(s), p), hint),
      locate,
    );
  }
  if (s.kind === 'mayhem') {
    field('Score needed', Number(s.points), (d, v) => (at(d).points = positive(v, 'Score')));
    if (s.near) {
      field('Area radius · m', s.near.r ?? 100, (d, v) => (at(d).near!.r = positive(v, 'Radius')));
      button('Score anywhere', () => update((s) => delete s.near));
    } else
      button('Set score area', () =>
        place((s, [x, z]) => (s.near = { x, z, r: 100 }), 'Tap the centre of the scoring area'),
      );
  }
  if (['goto', 'deliver', 'collect'].includes(s.kind))
    field('Reach · m', s.r ?? (s.kind === 'collect' ? 3.5 : 10), (d, v) => {
      const r = positive(v, 'Reach');
      if (s.kind !== 'collect' && r < 7) throw Error('Use a reach of at least 7 metres.');
      at(d).r = r;
    });
  if (s.kind === 'goto')
    picker('Travel', ['Walk or drive', 'Drive only'], Number(!!s.inCar), (n) => update((s) => (s.inCar = !!n)));
  if (s.kind === 'deliver')
    field('Car health · %', 100 * (s.minHealth ?? 0), (d, v) => {
      if (+v < 0 || +v > 100) throw Error('Set health between 0 and 100 percent.');
      at(d).minHealth = +v / 100;
    });
  const cars = ['destroy', 'enter', 'deliver'].includes(s.kind);
  const tags = actors(j, k)
    .filter((a) => a.do === (cars ? 'spawnCar' : 'spawnPed'))
    .map((a) => a.tag);
  if (s.tags) {
    s.tags.forEach((t, n) => {
      const choices = tags.filter((id) => id === t || !s.tags!.includes(id));
      picker('Target ' + (n + 1), choices, choices.indexOf(t), (v) => update((s) => (s.tags![n] = choices[v])));
      button('Remove target ' + (n + 1), () => update((s) => s.tags!.splice(n, 1))).disabled =
        s.tags!.length === 1;
    });
    button('Add target', () =>
      update((s) => {
        const free = tags.find((id) => !s.tags!.includes(id));
        if (free) {
          s.tags!.push(free);
          return;
        }
        throw Error('Add another ' + (cars ? 'car' : 'person') + ' at the start of the step first.');
      }),
    ).disabled = s.tags.length >= 40;
  } else if (cars || s.kind === 'pickup' || s.kind === 'knockOut') {
    if (s.tag && !tags.includes(s.tag)) tags.push(s.tag);
    if (cars) tags.unshift('No named car');
    picker('Named target', tags, s.tag ? tags.indexOf(s.tag) : 0, (n) =>
      update((step) => {
        if (!n && cars) delete step.tag;
        else {
          step.tag = tags[n];
          delete step.archetype;
        }
      }),
    );
  }
}

/** A valid file can still refer to actors that arrive too late for a step. */
export function timingIssues(job: MapJobDef, k: number): string[] {
  const s = job.steps[k],
    seen = new Set(actors(job, k).map((a) => a.tag)),
    issues = new Set<string>();
  const check = (tag?: string) => {
    if (tag && !seen.has(tag) && !(job.direct && tag === 'getaway'))
      issues.add('Place ' + tag + ' before it is needed');
  };
  check(s.tag);
  s.tags?.forEach(check);
  check(s.near?.tag);
  for (const f of s.fail ?? []) {
    check(f.down);
    check(f.wrecked);
    check(f.damaged);
    check(f.lost);
    check(f.reach);
    f.by?.forEach(check);
  }
  for (const a of [...(s.start ?? []), ...(s.done ?? [])]) {
    if (a.do === 'spawnPed' || a.do === 'spawnCar') {
      if (a.tag) seen.add(a.tag);
    } else check(a.tag);
    check(a.truck);
    check(a.walkTo);
  }
  const minimum = s.kind === 'survive' ? s.seconds : s.kind === 'loseHeat' ? 1.5 : 0;
  if (s.timer && minimum && s.timer <= minimum) issues.add('Allow more than ' + minimum + ' seconds to finish');
  if (s.kind === 'mayhem' && Number(s.points) > 1e5) issues.add('Over 100,000 points take very long');
  if (s.kind === 'survive' && (s.seconds ?? 0) > 1800) issues.add('Over half an hour is very long');
  return [...issues];
}
/** Faster than any car in the game, m/s: a deadline that asks for more cannot be met. */
const fastest = 50;
/** A deadline that is over before anybody could be there, driving straight from the place before. */
export function tooShort(c: MapContent, job: MapJobDef, k: number, spawn: Pt): string[] {
  const s = job.steps[k];
  if (!s.timer) return [];
  const phone = c.payphones?.find((p) => p.id === (job.phone ?? c.arcs?.find((a) => a.id === (job.arc ?? 'main'))?.phone));
  let from: Pt | undefined = phone && !job.direct ? [phone.x, phone.z] : spawn;
  for (let i = 0; i < k; i++) {
    const before = job.steps[i];
    const at = destinations(c, job, i).at(-1);
    // Where a chase, a fight or a rampage ends is anybody's guess.
    if (at && ['goto', 'deliver', 'pickup', 'enter', 'race'].includes(before.kind)) from = at;
    else if (at || before.kind === 'loseHeat' || before.kind === 'survive' || before.kind === 'mayhem') from = undefined;
  }
  if (!from || !['goto', 'deliver', 'pickup', 'enter', 'race', 'collect'].includes(s.kind)) return [];
  const reach = s.kind === 'collect' ? (s.r ?? 3.5) : Math.max(7, s.r ?? 10);
  const way = destinations(c, job, k);
  const far = (p: Pt, q: Pt) => Math.max(0, Math.hypot(p[0] - q[0], p[1] - q[1]) - 2 * reach);
  const meters =
    s.kind === 'race'
      ? way.reduce((sum, p, i) => sum + far(i ? way[i - 1] : from, p), 0)
      : Math.max(0, ...way.map((p) => far(from, p)));
  const least = Math.ceil(meters / fastest);
  return s.timer < meters / fastest ? ['The way takes at least ' + least + ' seconds'] : [];
}
