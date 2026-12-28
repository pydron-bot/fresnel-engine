import { expect, it } from 'vitest';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { actors, destinations, switchKind } from '../examples/studio/jobFields';
import { addActivity, jobStep, stepTypes } from '../examples/studio/curbsideTasks';
import { encodeMap, readMap } from '../examples/curbside-city/workshop/roads';
function town() {
  const m = newCurbsideTown('Beach', () => false);
  addActivity(m, 'jobs', [20, 5]);
  return m;
}
it('creates every objective through the same change used by the picker, with valid unique targets', () => {
  const m = town(),
    job = m.content.jobs[0];
  job.steps = stepTypes.map(() => jobStep('goto', [0, 0]));
  stepTypes.forEach((kind, k) => switchKind(job, k, kind, [k, 5]));
  const c = readMap(encodeMap(m)).content,
    copy = c.jobs[0];
  expect(copy.steps.map((s) => s.kind)).toEqual(stepTypes);
  expect(copy.steps).toHaveLength(12);
  const tags = actors(copy).map((a) => a.tag);
  expect(new Set(tags).size).toBe(4);
  copy.steps.forEach((s, k) => {
    if (s.tag || s.tags || Array.isArray(s.points) || s.near) expect(destinations(c, copy, k)).toEqual([[k, 5]]);
  });
});
it('preserves the cast, cues, deadline and path across objective edits', () => {
  const m = town(),
    j = m.content.jobs[0];
  switchKind(j, 0, 'pickup', [5, 6]);
  j.steps[0].timer = 20;
  j.steps[0].done = [{ do: 'board', tag: 'person1' }];
  j.steps.push({ kind: 'pickup', text: 'Find the passenger', tag: 'person1' });
  switchKind(j, 0, 'collect', [1, 2]);
  j.steps[0].points = [
    [1, 2],
    [3, 4],
  ];
  switchKind(j, 0, 'race', [0, 0]);
  const c = readMap(encodeMap(m)).content;
  expect(c.jobs[0].steps[0]).toMatchObject({
    timer: 20,
    points: [
      [1, 2],
      [3, 4],
    ],
    done: [{ do: 'board', tag: 'person1' }],
  });
  expect(destinations(c, c.jobs[0], 1)).toEqual([[5, 6]]);
});

import { newAction, newFailure } from '../examples/studio/jobActions';
it('authors every action and failure with references the map importer can resolve', () => {
  const m = town(),
    j = m.content.jobs[0],
    s = j.steps[0];
  expect(() => newFailure(j, 0, 'lost')).toThrow('car');
  expect(() => newAction(j, 0, 'start', 'board')).toThrow('person');
  for (const kind of [
    'spawnCar',
    'spawnCar',
    'spawnPed',
    'spawnPed',
    'wanted',
    'give',
    'drive',
    'board',
    'tow',
    'say',
  ] as const) {
    (s.start ??= []).push(newAction(j, 0, 'start', kind, [5, 10]));
  }
  s.done = [newAction(j, 0, 'done', 'alight')];
  for (const key of ['down', 'damaged', 'wrecked', 'lost', 'reach'] as const)
    (s.fail ??= []).push(newFailure(j, 0, key));
  const imported = readMap(encodeMap(m)).content.jobs[0].steps[0];
  expect(imported).toMatchObject(s);
  expect(imported.fail![4]).toMatchObject({ reach: 'person1', by: ['person2'] });
  expect(imported.start![8]).toMatchObject({ tag: 'car1', truck: 'car2' });
});

import { MissionEngine, type MapContent, type MapJobStep } from '../examples/curbside-city/missions';
import { CustomJobs } from '../examples/curbside-city/customJobs';
import { MissionCast } from '../examples/curbside-city/missionCast';
import { RoadGraph } from '../src/kits/urban/index';
import { readFileSync } from 'node:fs';
function play(
  steps: MapJobStep[],
  agents: unknown[] = [],
  roads?: RoadGraph,
  content: MapContent = {},
  pedestrians: unknown[] = [],
) {
  const job = { id: 'test', title: 'Run', reward: 75, steps },
    map = { ...content, jobs: [job] };
  const engine = new MissionEngine(map);
  const car = { x: 0, z: 0, health: 1, yaw: 0, archetype: 'sedan', driving: true };
  const log: string[] = [];
  const traffic = {
    agents,
    mend: (a: { hp: number; wrecked: boolean }) => Object.assign(a, { hp: 100, wrecked: false }),
    takeAgent() {},
    updateAgentPaint() {},
  };
  const cast = new MissionCast(traffic as never, { pedestrians, recycleFarFrom() {} } as never);
  const script = new CustomJobs(engine, cast, map, {
    position: () => car,
    vehicle: () => car,
    applyArchetypeVehicle: (id) => (car.archetype = id),
    district: () => engine.activeJob!.steps[engine.stepIdx].near?.district ?? 'arts',
    message: (s) => {
      if (s) log.push(s);
    },
    give: (w) => log.push(w),
    mend: () => (car.health = 1),
    setHeat: (s) => log.push('clear ' + s),
    simulateCrossingWanted: (s) => log.push('wanted ' + s),
  }, roads);
  engine.script = script;
  engine.startJob(job);
  const tick = (dt = 1 / 60) => engine.update(dt, car.x, car.z, car.driving, car.archetype, 0);
  return { tick, car, log, engine, script, job, cast };
}
it('runs each cue once on simulation boundaries even when all steps fit one rendered frame', () => {
  const { log, tick, script } = play([
    {
      kind: 'enter',
      archetype: 'van',
      start: [{ do: 'give', weapon: 'smg' }],
      done: [{ do: 'wanted', stars: 2 }],
    },
    { kind: 'goto', x: 0, z: 0, start: [{ do: 'give', weapon: 'stinger' }], done: [{ do: 'wanted', stars: 0 }] },
    { kind: 'deliver', x: 0, z: 0, done: [{ do: 'say', lines: [{ who: 'Crew', text: 'Thanks' }] }] },
  ]);
  expect(tick().stepAdvanced).toBe(true);
  tick();
  expect(tick().completed?.reward).toBe(75);
  expect(log).toEqual(['smg', 'wanted 2', 'stinger', 'clear 0']);
  expect(script.closing[0].text).toBe('Thanks');
});
it('the deadline beats arrival on the same tick, with no cash until a successful retry', () => {
  const { tick, job, engine } = play([{ kind: 'goto', x: 0, z: 0, timer: 0.05, timeout: 'Late' }]);
  expect(tick(0.05).failed?.reason).toBe('Late');
  expect(engine.passedIds.size).toBe(0);
  expect(engine.getSnapshot()).toBeNull();
  engine.startJob(job);
  expect(tick().completed?.reward).toBe(75);
});
const spawn: MapJobStep['start'] = [
  { do: 'spawnCar', tag: 'a', x: 0, z: 0 },
  { do: 'spawnCar', tag: 'b', x: 2, z: 5 },
  { do: 'spawnPed', tag: 'friend', x: 0, z: 0 },
  { do: 'spawnPed', tag: 'pursuer', x: 0, z: 3, walkTo: 'friend' },
];
it('boards and releases a passenger, drives the truck and detaches its tow on takeover', () => {
  const { tick, car, script } = play([
    {
      kind: 'pickup',
      tag: 'friend',
      start: spawn,
      done: [
        { do: 'board', tag: 'friend' },
        { do: 'drive', tag: 'a', route: [[10, 0]], cruise: 5 },
        { do: 'tow', truck: 'a', tag: 'b' },
      ],
    },
    { kind: 'enter', tag: 'b', done: [{ do: 'alight', tag: 'friend' }] },
    { kind: 'deliver', tag: 'b', x: 50, z: 0, minHealth: 0.6 },
  ]);
  tick();
  tick(1);
  expect(script.target('friend')?.aboard).toBe(true);
  expect(script.target('a')?.x).toBeCloseTo(5);
  expect(script.target('b')?.x).toBeCloseTo(-1.8);
  script.take('b');
  tick();
  expect(script.target('b')?.truck).toBeUndefined();
  expect(script.target('friend')?.aboard).toBe(false);
  car.x = 50;
  car.health = 0.5;
  expect(tick().failed?.reason).toContain('damaged');
});
it.each(['damaged', 'lost', 'wrecked', 'down', 'reach'] as const)(
  'enforces %s and clears the cast on failure',
  (kind) => {
    const { car, script, tick } = play([
      {
        kind: 'survive',
        seconds: 12,
        start: spawn,
        fail: [
          {
            [kind]: kind === 'down' || kind === 'reach' ? 'friend' : 'a',
            by: ['pursuer'],
            below: 0.5,
            reason: 'Try again',
          },
        ],
      },
    ]);
    tick();
    if (kind === 'lost') car.z = 100;
    if (kind === 'down') script.target('friend')!.health = 0;
    if (kind === 'wrecked' || kind === 'damaged') {
      script.take('a');
      car.health = kind === 'wrecked' ? 0 : 0.4;
    }
    expect(tick(1).failed?.reason).toBe('Try again');
    expect(script.target('friend')).toBeUndefined();
  },
);
it('counts score only inside an authored area and respects drive-only destinations', () => {
  const { engine, car, tick } = play([
    { kind: 'mayhem', points: 500, near: { x: 30, z: 0, r: 10 } },
    { kind: 'goto', x: 30, z: 0, inCar: true },
  ]);
  engine.recordEvent({ type: 'mayhem', amount: 500 });
  expect(tick().stepAdvanced).toBe(false);
  car.x = 30;
  engine.recordEvent({ type: 'mayhem', amount: 500 });
  tick();
  car.driving = false;
  expect(tick().stepAdvanced).toBe(false);
  car.driving = true;
  expect(tick().completed?.reward).toBe(75);
});

import { timingIssues } from '../examples/studio/jobFields';
import { explain } from '../examples/studio/activityHelp';
it('points out impossible limits and references to actors that only appear at the finish', () => {
  const j = town().content.jobs[0];
  j.steps = [
    {
      kind: 'survive',
      seconds: 5,
      timer: 4,
      fail: [{ down: 'guest', reason: 'Missed' }],
      done: [{ do: 'spawnPed', tag: 'guest', x: 0, z: 0 }],
    },
  ];
  expect(timingIssues(j, 0)).toEqual(['Place guest before it is needed', 'Allow more than 5 seconds to finish']);
});
it('gives numbered controls the same help as their field in the guide', () => {
  expect(explain('Finish 4 speaker 2', 'jobs')).toContain('speaker');
  expect(explain('intro 1', 'jobs')).toContain('dialogue');
  expect(explain('Start 3 heading · °', 'jobs')).toContain('90');
  expect(explain('Target 1', 'jobs')).toContain('actor');
  expect(explain('Target', 'frenzies')).toContain('combo');
});

it('returns a borrowed traffic slot once when the player takes the car', () => {
  const car = {
    x: 80,
    z: 0,
    yaw: 0,
    paintHex: 0x112233,
    archetype: 'sedan',
    sceneLocked: false,
    sim: {},
    damage: {},
    wrecked: false,
  };
  let recycled = 0;
  const cast = new MissionCast(
    {
      agents: [car],
      mend() {},
      takeAgent() {
        recycled++;
      },
      updateAgentPaint(_car: unknown, colour: number) {
        car.paintHex = colour;
      },
    } as never,
    { pedestrians: [] } as never,
  );
  const engine = new MissionEngine({});
  engine.startJob({ id: 'ride', title: 'Ride', reward: 100, steps: [{ kind: 'enter', tag: 'cab' }] });
  cast.sync(engine, 0, 0, 1, [{ tag: 'cab', x: 5, z: 6, do: 'spawnCar', paint: '#aabbcc' }]);
  expect(car.sceneLocked).toBe(true);
  expect(car.paintHex).toBe(0xaabbcc);
  cast.handoff(car as never);
  cast.clear();
  expect(car.paintHex).toBe(0x112233);
  expect(car.sceneLocked).toBe(false);
  expect(cast.actor('cab')).toBeUndefined();
  expect(recycled).toBe(0);
});

it('keeps named targets across steps and ignores events for unrelated or repeated actors', () => {
  const { engine, tick } = play([
    { kind: 'destroy', tags: ['a', 'b'], start: spawn },
    { kind: 'knockOutAll', tags: ['friend', 'pursuer'] },
    { kind: 'knockOut', tag: 'last', start: [{ do: 'spawnPed', tag: 'last', x: 0, z: 0 }] },
  ]);
  for (const tag of ['other', 'b', 'b']) engine.recordEvent({ type: 'wreck', tag });
  expect(tick().stepAdvanced).toBe(false);
  expect(engine.getSnapshot()?.progress).toBe(1);
  engine.recordEvent({ type: 'wreck', tag: 'a' });
  expect(tick().stepAdvanced).toBe(true);
  for (const tag of ['pursuer', 'other', 'pursuer']) engine.recordEvent({ type: 'knockdown', tag });
  expect(tick().stepAdvanced).toBe(false);
  engine.recordEvent({ type: 'knockdown', tag: 'friend' });
  expect(tick().stepAdvanced).toBe(true);
  engine.recordEvent({ type: 'knockdown', tag: 'last' });
  expect(tick().completed?.reward).toBe(75);
});

const agent = () => ({
  x: 90, z: 90, yaw: 0, paintHex: 0, archetype: 'limo', hp: 100, maxHp: 100, wrecked: false,
  sceneLocked: false, damage: {}, sim: {},
});
const cityJob = (id: string): MapJobStep[] =>
  JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8')).content.jobs.find(
    (j: { id: string }) => j.id === id,
  ).steps;
it('LOUDEST CITY can be finished after the limo went up too early', () => {
  const cars = [agent(), agent(), agent(), agent(), agent()];
  const { engine, tick, cast, script } = play(cityJob('s12-loudest'), cars);
  tick();
  const limo = cast.actor('lulllimo') as ReturnType<typeof agent>;
  limo.wrecked = true;
  engine.recordEvent({ type: 'wreck', tag: 'lulllimo' });
  tick();
  engine.recordEvent({ type: 'mayhem', amount: 6000 });
  expect(tick().stepAdvanced).toBe(true);
  for (let i = 0; i < 60; i++) tick();
  const again = cast.actor('lulllimo') as ReturnType<typeof agent>;
  expect(again).not.toBe(limo);
  expect(again.wrecked).toBe(false);
  // Near the place it began at, on its way again.
  expect(Math.abs(script.target('lulllimo')!.x + 94)).toBeLessThan(15);
  again.wrecked = true;
  engine.recordEvent({ type: 'wreck', tag: 'lulllimo' });
  expect(tick().completed?.reward).toBe(75);
});
it('a target that burns out without the player comes back, and one that still burns counts when it blows up', () => {
  const { engine, tick, cast } = play(
    [{ kind: 'destroy', tags: ['a'], start: [{ do: 'spawnCar', tag: 'a', x: 40, z: 0 }] }],
    [agent(), agent()],
  );
  tick();
  const first = cast.actor('a') as ReturnType<typeof agent>;
  first.wrecked = true;
  tick();
  tick();
  const second = cast.actor('a') as ReturnType<typeof agent>;
  expect(second).not.toBe(first);
  second.hp = 0;
  tick();
  expect(cast.actor('a')).toBe(second);
  second.wrecked = true;
  engine.recordEvent({ type: 'wreck', tag: cast.tag(second as never) });
  expect(tick().completed?.reward).toBe(75);
});
it('a marked car counts when it blows up under the player', () => {
  const { car, script, tick } = play([
    { kind: 'destroy', tags: ['a'], start: [{ do: 'spawnCar', tag: 'a', x: 0, z: 0 }] },
  ]);
  tick();
  script.take('a');
  car.health = 0;
  expect(tick().completed?.reward).toBe(75);
});
it('says so when the delivery car is gone, and puts back a car nobody has taken yet', () => {
  const start: MapJobStep['start'] = [{ do: 'spawnCar', tag: 'van', x: 40, z: 0 }];
  const waiting = play([{ kind: 'enter', tag: 'van', start }]);
  waiting.tick();
  waiting.script.target('van')!.health = 0;
  waiting.tick();
  expect(waiting.script.target('van')!.health).toBe(1);
  const { car, script, tick } = play([
    { kind: 'enter', tag: 'van', start },
    { kind: 'deliver', tag: 'van', x: 90, z: 0 },
  ]);
  tick();
  script.take('van');
  expect(tick().stepAdvanced).toBe(true);
  car.health = 0;
  expect(tick().failed?.reason).toContain('wrecked');
});
it('a call taken again does not begin with a car too damaged to deliver', () => {
  const { car, job, engine, tick } = play([{ kind: 'deliver', x: 50, z: 0, minHealth: 0.8 }]);
  car.health = 0.7;
  expect(tick().failed?.reason).toContain('damaged');
  engine.startJob(job);
  expect(tick().failed).toBeUndefined();
  car.x = 50;
  expect(tick().completed?.reward).toBe(75);
});
it('a car without a route of its own keeps to the streets', () => {
  const roads = RoadGraph.fromNetwork(
    [
      { id: 'a', x: 0, z: 0 },
      { id: 'b', x: 100, z: 0 },
      { id: 'c', x: 100, z: 100 },
    ],
    [
      { a: 'a', b: 'b' },
      { a: 'b', b: 'c' },
    ],
  );
  const { tick, script } = play(
    [
      {
        kind: 'survive',
        seconds: 1e4,
        start: [{ do: 'spawnCar', tag: 'a', x: 10, z: 3, heading: Math.PI / 2, drive: true, cruise: 10 }],
      },
    ],
    [],
    roads,
  );
  let far = 0,
    turned = false;
  for (let i = 0; i < 3600; i++) {
    tick();
    const { x, z } = script.target('a')!;
    far = Math.max(far, Math.min(Math.abs(z), Math.abs(x - 100)));
    turned ||= z > 80;
    expect(Math.max(x, z)).toBeLessThan(106);
  }
  expect(turned).toBe(true);
  expect(far).toBeLessThan(5);
});
it.each(['city', 'lowkey', 'northridge', 'northpass', 'palmera', 'sterling', 'testlake'])(
  'a good player finishes every job of %s played as an own map',
  (id) => {
    const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
    for (const job of map.content?.jobs ?? []) {
      const people = Array.from({ length: 40 }, () => ({
        x: 900, z: 900, hp: 100, ko: false, mode: 'walk', sceneLocked: false,
      }));
      const { engine, tick, cast, script, car } = play(
        job.steps, Array.from({ length: 12 }, agent), undefined, map.content, people,
      );
      let paid = 0;
      for (let i = 0; i < 60 * 400 && !paid; i++) {
        const step = engine.activeJob!.steps[engine.stepIdx];
        const to = engine.getSnapshot()!.targetPos;
        if (to) Object.assign(car, { x: to.x, z: to.z });
        if (step.kind === 'enter' && step.tag) script.take(step.tag);
        if (step.kind === 'mayhem') engine.recordEvent({ type: 'mayhem', amount: 100 });
        const foes = step.kind === 'survive' ? (step.fail ?? []).flatMap((f) => f.by ?? []) : [];
        for (const tag of [...engine.remainingActors().map((a) => a.tag), ...foes]) {
          const body = cast.actor(tag);
          if (!body) continue;
          if ('wrecked' in body) body.wrecked = true;
          else body.ko = true;
          engine.recordEvent({ type: 'wrecked' in body ? 'wreck' : 'knockdown', tag });
        }
        const now = tick();
        if (now.failed) throw Error(`${job.id} step ${engine.stepIdx + 1}: ${now.failed.reason}`);
        paid = now.completed?.reward ?? 0;
      }
      expect(paid, job.id + ' step ' + (engine.stepIdx + 1)).toBeGreaterThan(0);
    }
  },
);
