import { WEAPON_KINDS, CONTENT_LIMITS, type MapContent } from '../curbside-city/workshop/mapContent';
import { ALL_VEHICLE_ARCHETYPES } from '../curbside-city/vehicles';
import type { MapJobDef, MapJobStep, StartAction, JobFailure } from '../curbside-city/missions';
import type { Pt } from '../curbside-city/workshop/mapFile';
import type { Controls } from './curbsideStory';
import { actors, positive, routeFields, type Update, type Place } from './jobFields';
import { uniqueId } from './curbsideMaker';
import { stepPoint } from './curbsideTasks';

type Phase = 'start' | 'done';
const names = {
  spawnPed: 'Person',
  spawnCar: 'Car',
  wanted: 'Wanted level',
  give: 'Weapon',
  board: 'Get in',
  alight: 'Get out',
  drive: 'Drive',
  tow: 'Tow',
  say: 'Call',
};
type Kind = keyof typeof names;
const failures = {
  wrecked: 'Car wrecked',
  damaged: 'Car damaged',
  lost: 'Car left behind',
  down: 'Person down',
  reach: 'Person reached',
};
type Rule = keyof typeof failures;
function pool(j: MapJobDef, k: number, phase: Phase) {
  const list = actors(j, k, phase === 'done');
  return {
    people: list.filter((a) => a.do === 'spawnPed').map((a) => a.tag),
    cars: list.filter((a) => a.do === 'spawnCar').map((a) => a.tag),
  };
}
function requireTag(tags: string[], people = false) {
  if (!tags.length) throw Error(people ? 'Place a person first.' : 'Place a car first.');
  return tags[0];
}
export function newAction(j: MapJobDef, k: number, phase: Phase, kind: Kind, [x, z]: Pt = [0, 0]): StartAction {
  const { people, cars } = pool(j, k, phase);
  const id = (prefix: string) =>
    uniqueId(
      actors(j).map((a) => ({ id: a.tag })),
      prefix,
    );
  switch (kind) {
    case 'spawnCar':
      return { do: kind, tag: id('car'), x, z, heading: 0, archetype: 'sedan', paint: '#fc953a' };
    case 'spawnPed':
      return { do: kind, tag: id('person'), x, z, shirt: '#42cfd6' };
    case 'wanted':
      return { do: kind, stars: 1 };
    case 'give':
      return { do: kind, weapon: 'pistol' };
    case 'board':
    case 'alight':
      return { do: kind, tag: requireTag(people, true) };
    case 'drive':
      return { do: kind, tag: requireTag(cars), cruise: 10 };
    case 'tow':
      if (cars.length < 2) throw Error('Place two different cars before adding a tow.');
      return { do: kind, tag: cars[0], truck: cars[1] };
    case 'say':
      return { do: kind, lines: [{ who: 'Dispatch', text: 'Keep moving.' }] };
  }
}
export function newFailure(j: MapJobDef, k: number, kind: Rule): JobFailure {
  const { people, cars } = pool(j, k, 'start');
  const ped = kind === 'down' || kind === 'reach';
  if (kind === 'reach' && people.length < 2) throw Error('Place the person to protect and a pursuer first.');
  return {
    reason: failures[kind],
    [kind]: requireTag(ped ? people : cars, ped),
    ...(kind === 'reach' ? { by: [people[1]] } : kind === 'damaged' ? { below: 1 } : {}),
  };
}
type Tools = Controls & { update: Update; place: Place; locate: (p: Pt) => void; root: HTMLElement };
function heading(root: HTMLElement, title: string) {
  const h = document.createElement('h3');
  h.textContent = title;
  root.append(h);
}
export function actionFields(c: MapContent, i: number, k: number, phase: Phase, tools: Tools) {
  const { root, update, place, locate, button, picker, field } = tools;
  const j = c.jobs[i],
    s = j.steps[k];
  const { people, cars } = pool(j, k, phase);
  const label = phase === 'start' ? 'Start' : 'Finish';
  heading(root, label + ' actions');
  const list = s[phase] ?? [];
  if (list.length < CONTENT_LIMITS.actions) {
    const kinds = Object.keys(names) as Kind[];
    picker('Add ' + phase + ' action', ['Add action…', ...Object.values(names)], 0, (n) => {
      const kind = kinds[n - 1];
      if (!kind) return;
      const add = (s: MapJobStep, p?: Pt) => (s[phase] ??= []).push(newAction(j, k, phase, kind, p));
      if (kind === 'spawnCar' || kind === 'spawnPed')
        place(add, 'Tap where the ' + names[kind].toLowerCase() + ' appears');
      else update((s) => add(s));
    });
  }
  list.forEach((a, index) => {
    const title = label + ' ' + (index + 1);
    heading(root, title + ' · ' + (names[a.do as Kind] ?? a.do) + (a.tag ? ' · ' + a.tag : ''));
    const item = (s: MapJobStep) => s[phase]![index];
    const change = (fn: (a: StartAction) => void) => update((s) => fn(item(s)));
    const input = (name: string, value: string | number, set: (a: StartAction, v: string) => void) =>
      field(title + ' ' + name, value, (d, v) => set(item(d.jobs[i].steps[k]), v));
    const choice = (
      name: string,
      options: readonly string[],
      value: string,
      set: (a: StartAction, v: string) => void,
    ) => picker(title + ' ' + name, options, options.indexOf(value), (n) => change((a) => set(a, options[n])));
    if (a.do === 'spawnCar' || a.do === 'spawnPed' || a.do === 'scene') {
      const p = stepPoint(c, { kind: 'goto', ...a });
      if (p) button('Locate ' + title, () => locate(p));
      button('Move ' + title, () =>
        place((s, [x, z]) => {
          const t = item(s);
          delete t.at;
          delete t.snap;
          delete t.off;
          Object.assign(t, { x, z });
        }, 'Tap the new position'),
      );
      if (a.do !== 'scene') {
        const key = a.do === 'spawnCar' ? 'paint' : 'shirt';
        input(key, a[key] ?? '#42cfd6', (a, v) => {
          if (!/^#[0-9a-f]{6}$/i.test(v)) throw Error('Use # and six colour digits, like #42cfd6.');
          a[key] = v;
        });
      }
    }
    if (a.do === 'spawnCar') {
      choice('vehicle', ALL_VEHICLE_ARCHETYPES, a.archetype!, (a, v) => (a.archetype = v));
      input(
        'heading · °',
        Math.round(((a.heading ?? 0) * 180) / Math.PI),
        (a, v) => (a.heading = (+v * Math.PI) / 180),
      );
      button(a.drive ? 'Drive · on' : 'Drive · off', () => change((t) => (t.drive = !t.drive)));
      if (a.drive) input('wait · s', a.wait ?? 0, (a, v) => (a.wait = Math.max(0, +v)));
    }
    if (a.do === 'spawnPed') {
      choice('Walk to', ['Stay here', ...people.filter((t) => t !== a.tag)], a.walkTo ?? 'Stay here', (a, v) => {
        if (v === 'Stay here') delete a.walkTo;
        else a.walkTo = v;
      });
      if (a.walkTo) input('delay · s', a.delay ?? 0, (a, v) => (a.delay = Math.max(0, +v)));
    }
    if (a.do === 'wanted')
      picker(
        title + ' stars',
        ['Clear police', '1 star', '2 stars', '3 stars', '4 stars', '5 stars'],
        a.stars!,
        (n) => change((a) => (a.stars = n)),
      );
    if (a.do === 'give') choice('weapon', WEAPON_KINDS, a.weapon!, (a, v) => (a.weapon = v));
    if (a.do === 'board' || a.do === 'alight') choice('passenger', people, a.tag!, (a, v) => (a.tag = v));
    if (a.do === 'drive' || a.do === 'tow')
      choice(
        'car',
        cars.filter((t) => t !== a.truck),
        a.tag!,
        (a, v) => (a.tag = v),
      );
    if (a.do === 'tow')
      choice(
        'truck',
        cars.filter((t) => t !== a.tag),
        a.truck!,
        (a, v) => (a.truck = v),
      );
    if (a.do === 'drive' || (a.do === 'spawnCar' && a.drive)) {
      input('speed · m/s', a.cruise ?? 10, (a, v) => (a.cruise = positive(v, 'Speed')));
      if (a.route) {
        routeFields(
          a.route,
          'waypoint',
          tools,
          (fn) => change((a) => fn(a.route!)),
          (fn, hint) => place((s, p) => fn(item(s).route!, p), hint),
          locate,
        );
        button('Clear route', () => change((a) => delete a.route));
      } else button('Add waypoint', () => place((s, p) => (item(s).route = [p]), 'Tap the first waypoint'));
    }
    if (a.do === 'say' && !(phase === 'start' && list.find((v) => v.do === 'say') === a)) {
      a.lines?.forEach((l, n) => {
        input('speaker ' + (n + 1), l.who, (a, v) => (a.lines![n].who = v));
        input('line ' + (n + 1), l.text, (a, v) => (a.lines![n].text = v));
        button('Remove line ' + (n + 1), () => change((a) => a.lines!.splice(n, 1))).disabled =
          a.lines!.length === 1;
      });
      button('Add line', () => change((a) => a.lines!.push({ who: 'Dispatch', text: 'Keep moving.' }))).disabled =
        a.lines!.length >= CONTENT_LIMITS.lines;
    }
    if (index)
      button('Earlier', () =>
        update((s) => {
          const list = s[phase]!;
          list.splice(index - 1, 0, ...list.splice(index, 1));
        }),
      );
    button('Remove ' + title, () => update((s) => s[phase]!.splice(index, 1)));
  });
}

export function failureFields(
  c: MapContent,
  i: number,
  k: number,
  { root, button, picker, field, update }: Tools,
) {
  const j = c.jobs[i],
    s = j.steps[k],
    list = s.fail ?? [];
  const { people, cars } = pool(j, k, 'start');
  heading(root, 'Fail this step');
  if (list.length < 8)
    picker('Add failure', ['Add failure…', ...Object.values(failures)], 0, (n) => {
      if (n) update((s) => (s.fail ??= []).push(newFailure(j, k, (Object.keys(failures) as Rule[])[n - 1])));
    });
  list.forEach((f, index) => {
    const key = (Object.keys(failures) as Rule[]).find((key) => f[key]);
    const change = (fn: (f: JobFailure) => void) => update((s) => fn(s.fail![index]));
    const title = 'Failure ' + (index + 1);
    heading(root, title);
    if (key) {
      const options = key === 'reach' || key === 'down' ? people.filter((tag) => !f.by?.includes(tag)) : [...cars];
      if (f[key] && !options.includes(f[key]!)) options.push(f[key]!);
      picker(failures[key], options, options.indexOf(f[key]!), (n) => change((f) => (f[key] = options[n])));
      if (key === 'damaged')
        field('Below health · %', 100 * (f.below ?? 1), (d, v) => {
          if (+v <= 0 || +v > 100) throw Error('Choose health above zero and up to 100 percent.');
          d.jobs[i].steps[k].fail![index].below = +v / 100;
        });
      if (key === 'reach') {
        const free = people.filter((t) => t !== f.reach && !f.by?.includes(t));
        f.by?.forEach((tag, n) => {
          picker('Pursuer ' + (n + 1), [tag, ...free], 0, (v) => change((f) => (f.by![n] = [tag, ...free][v])));
          button('Remove pursuer ' + (n + 1), () => change((f) => f.by!.splice(n, 1))).disabled =
            f.by!.length <= 1;
        });
        button('Add pursuer', () => change((f) => (f.by ??= []).push(free[0]))).disabled =
          !free.length || (f.by?.length ?? 0) >= 40;
      }
    }
    field('Reason ' + (index + 1), f.reason, (d, v) => (d.jobs[i].steps[k].fail![index].reason = v));
    button('Remove failure ' + (index + 1), () => update((s) => s.fail!.splice(index, 1)));
  });
}
