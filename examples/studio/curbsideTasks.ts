import { emptyContent, type MapContent } from '../curbside-city/workshop/mapContent';
import type { MapFile, Pt } from '../curbside-city/workshop/mapFile';
import type { MapJobStep } from '../curbside-city/missions';
import { uniqueId } from './curbsideMaker';

export const sections = ['jobs', 'races', 'frenzies', 'payphones', 'packages'] as const;
export type Group = (typeof sections)[number];
export const stepTypes = [
  'goto',
  'deliver',
  'enter',
  'loseHeat',
  'survive',
  'collect',
  'pickup',
  'destroy',
  'knockOutAll',
  'mayhem',
  'race',
  'knockOut',
] as const;
export function jobStep(kind: (typeof stepTypes)[number], [x, z]: Pt, taken: string[] = []): MapJobStep {
  const tag = (id: string) =>
    uniqueId(
      taken.map((id) => ({ id })),
      id,
    );
  switch (kind) {
    case 'collect':
    case 'race':
      return {
        kind,
        points: [[x, z]],
        text: kind === 'collect' ? 'Collect the parcels' : 'Pass the gates in order',
      };
    case 'mayhem':
      return { kind, points: 2500, text: 'Score 2,500 points', near: { x, z, r: 100 } };
    case 'destroy': {
      const id = tag('car');
      return {
        kind,
        tags: [id],
        text: 'Wreck the marked car',
        start: [{ do: 'spawnCar', tag: id, x, z, heading: 0, archetype: 'sedan', paint: '#f58f40' }],
      };
    }
    case 'pickup':
    case 'knockOut':
    case 'knockOutAll': {
      const id = tag('person');
      return {
        kind,
        text: kind === 'pickup' ? 'Meet the passenger' : 'Knock out the marked targets',
        ...(kind === 'knockOutAll' ? { tags: [id] } : { tag: id }),
        start: [{ do: 'spawnPed', tag: id, x, z }],
      };
    }
    case 'enter':
      return { kind, text: 'Get in a car' };
    case 'loseHeat':
      return { kind, text: 'Lose the police' };
    case 'survive':
      return { kind, text: 'Stay alive', seconds: 20 };
    case 'deliver':
      return { kind, x, z, text: 'Deliver the car', r: 7 };
    case 'goto':
      return { kind, x, z, text: 'Reach the marker', r: 7 };
  }
}
/** What the editor calls gate `k` of a race with `count` of them. */
export const gateName = (k: number, count: number) =>
  k === 0 ? 'Start' : k === count - 1 ? 'Finish' : 'Gate ' + k;
export function stepPoint(c: MapContent, s: MapJobStep): Pt | undefined {
  if (s.near) return stepPoint(c, { kind: 'goto', ...s.near });
  if (Array.isArray(s.at)) return s.at;
  const p = s.at ? c.places?.find((v) => v.id === s.at) : s;
  if (p?.x !== undefined && p.z !== undefined) return [p.x, p.z];
}
export function addActivity(m: MapFile, g: Group, [x, z]: Pt) {
  // Authoring files can omit the whole section, or just its empty lists.
  const c = (m.content ??= {} as MapContent);
  if (!c[g]) Object.assign(c, { [g]: [] });
  const data = { ...emptyContent(), ...c };
  const used = [...data.places, ...data.payphones, ...data.frenzies, ...data.races, ...data.jobs, ...data.gangs];
  const spawn = m.places.spawn;
  switch (g) {
    case 'jobs': {
      const id = uniqueId(used, 'job');
      const phone = data.payphones[0]?.id ?? uniqueId(used, 'phone');
      // Kiosks are solid. Leave the car clear and keep the booth inside its 4.5 m call radius.
      if (!data.payphones.length) {
        const heading = spawn.heading ?? 0;
        (c.payphones ??= []).push({
          id: phone,
          x: spawn.x - 4 * Math.cos(heading),
          z: spawn.z + 4 * Math.sin(heading),
        });
      }
      if (!data.arcs.some((a) => a.id === 'main')) (c.arcs ??= []).push({ id: 'main', name: 'Local calls' });
      c.jobs.push({
        id,
        title: 'Coastal delivery',
        phone,
        arc: 'main',
        reward: 500,
        steps: [jobStep('goto', [x, z])],
      });
      break;
    }
    case 'races': {
      const a = spawn.x,
        b = spawn.z;
      if (Math.hypot(a - x, b - z) < 16) throw Error('Tap a finish at least 16 m from the start.');
      c.races.push({
        id: uniqueId(used, 'race'),
        name: 'Seafront sprint',
        points: [
          [a, b],
          [(a + x) / 2, (b + z) / 2],
          [x, z],
        ],
      });
      break;
    }
    case 'payphones':
      c.payphones.push({ id: uniqueId(used, 'phone'), x, z });
      break;
    case 'packages':
      c.packages.push({ x, z });
      break;
    case 'frenzies':
      c.frenzies.push({ id: uniqueId(used, 'frenzy'), x, z, goal: 'drift', target: 4, seconds: 30 });
      break;
  }
  return c[g].length - 1;
}
export function removeActivity(c: MapContent, g: Group, i: number) {
  if (g === 'payphones') {
    const id = c.payphones[i].id;
    const other = c.payphones.find((p) => p.id !== id);
    for (const a of c.arcs ?? [])
      if (a.phone === id) {
        if (other) a.phone = other.id;
        else if (c.jobs?.some((j) => !j.direct && !j.phone && (j.arc ?? 'main') === a.id))
          throw Error('Add another phone or remove its jobs first.');
        else delete a.phone;
      }
    for (const j of c.jobs ?? [])
      if (j.phone === id) {
        if (!other) throw Error('Add another phone or remove its jobs first.');
        j.phone = other.id;
      }
  }
  c[g].splice(i, 1);
}
