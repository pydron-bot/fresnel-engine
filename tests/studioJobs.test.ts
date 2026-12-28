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

import { MissionEngine, type MapJobStep } from '../examples/curbside-city/missions';
import { CustomJobs } from '../examples/curbside-city/customJobs';
import { MissionCast } from '../examples/curbside-city/missionCast';
function play(steps: MapJobStep[]) {
  const job = { id: 'test', title: 'Run', reward: 75, steps },
    map = { jobs: [job] };
  const engine = new MissionEngine(map);
  const car = { x: 0, z: 0, health: 1, yaw: 0, archetype: 'sedan', driving: true };
  const log: string[] = [];
  const cast = new MissionCast({ agents: [] } as never, { pedestrians: [] } as never);
  const script = new CustomJobs(engine, cast, map, {
    position: () => car,
    vehicle: () => car,
    applyArchetypeVehicle: (id) => (car.archetype = id),
    district: () => 'arts',
    message: (s) => {
      if (s) log.push(s);
    },
    give: (w) => log.push(w),
    setHeat: (s) => log.push('clear ' + s),
    simulateCrossingWanted: (s) => log.push('wanted ' + s),
  });
  engine.script = script;
  engine.startJob(job);
  const tick = (dt = 1 / 60) => engine.update(dt, car.x, car.z, car.driving, car.archetype, 0);
  return { tick, car, log, engine, script, job };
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
