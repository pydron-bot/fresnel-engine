import { expect, it } from 'vitest';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { readMap, encodeMap } from '../examples/curbside-city/workshop/roads';
const fresh = () => new CurbsideDocument(encodeMap(newCurbsideTown('Quiet Bay', () => false)));
it('creates a playable coastal street without writing over a named town', () => {
  const d = fresh(),
    m = readMap(d.exportForGame());
  expect(m.name).toBe('Quiet Bay');
  expect(m.roads.edges).toHaveLength(1);
  expect(m.surfaces[0].kind).toBe('land');
  expect(newCurbsideTown(m.name, (id) => id === m.id).id).toBe('town-quiet-bay-2');
  expect(() => newCurbsideTown(' ', () => false)).toThrow();
});

import { applyStreet, centreLine, removeStreet } from '../examples/studio/curbsideMaker';
it('splits a street at a drawn endpoint, bends it, raises a deck and undoes it atomically', () => {
  const doc = fresh(),
    before = doc.exportForGame();
  let id = '';
  doc.edit((m) => {
    id = applyStreet(
      m,
      [
        { x: 3, z: 0.1 },
        { x: 6, z: -27 },
        { x: 4, z: -81 },
      ],
      { ...m.roads.edges[0], id: '', deck: { height: 2, ramp: [14, 14] } },
      3,
    );
  });
  const map = readMap(doc.exportForGame()),
    e = map.roads.edges.find((e) => e.id === id)!;
  expect(map.roads.edges).toHaveLength(3);
  expect(centreLine(map, e)[0].z).toBe(0);
  expect(e.deck?.height).toBe(2);
  expect(e.via).toEqual([[6, -27]]);
  doc.edit((m) => removeStreet(m, id));
  expect(doc.map.roads.nodes).toHaveLength(3);
  doc.history(false);
  doc.history(false);
  expect(doc.exportForGame()).toBe(before);
  expect(() => doc.edit((m) => removeStreet(m, 'front'))).toThrow();
});

import { polygon } from '../examples/studio/curbsideMaker';
it('closes a painted boundary and rejects crossed edges', () => {
  const p = [
    { x: 0, z: 0 },
    { x: 25, z: 0 },
    { x: 25, z: 25 },
    { x: 0, z: 25 },
  ];
  expect(polygon([...p, p[0]])).toHaveLength(4);
  expect(() => polygon([p[0], p[2], p[1], p[3]])).toThrow(/crosses/);
});

import { placeLot, setLotKind } from '../examples/studio/curbsideMaker';
it('copies painted lots independently and converts between district and cottage styles', () => {
  const d = fresh();
  d.edit((m) => {
    placeLot(m, { x: 0, z: 20 });
    Object.assign(m.lots[0], { sign: 'GULL GAS', wall: 3, roof: 4, rot: 1.4 });
    placeLot(m, { x: 30, z: 20 }, m.lots[0]);
    setLotKind(m.lots[0], 'building');
  });
  const [a, b] = readMap(d.exportForGame()).lots;
  expect(a.rot).toBeCloseTo(Math.PI / 2);
  expect(a.style).toBe('residential');
  expect(a.id).not.toBe(b.id);
  expect(b).toMatchObject({ sign: 'GULL GAS', wall: 3, roof: 4 });
  d.edit((m) => setLotKind(m.lots[0], 'shop'));
  expect(readMap(d.exportForGame()).lots[0].style).toBeUndefined();
});

import { addActivity, removeActivity, jobStep } from '../examples/studio/curbsideTasks';
it('makes jobs, phones, steps and race gates in raw towns without a content section', () => {
  const d = fresh();
  d.edit((m) => {
    Reflect.deleteProperty(m, 'content');
    addActivity(m, 'jobs', [34, 3]);
    m.content.jobs[0].steps.push(jobStep('survive', [0, 0]));
    addActivity(m, 'races', [82, 3]);
    addActivity(m, 'packages', [22, 10]);
    addActivity(m, 'frenzies', [2, 0]);
  });
  const c = readMap(d.exportForGame()).content;
  expect(c.jobs[0].phone).toBe(c.payphones[0].id);
  expect(c.payphones[0]).toMatchObject({ x: -75, z: 9 });
  expect(c.races[0].points).toHaveLength(3);
  expect(c.jobs[0].steps[1].kind).toBe('survive');
  expect(() => d.edit((m) => removeActivity(m.content, 'payphones', 0))).toThrow(/another phone/);
  d.edit((m) => {
    addActivity(m, 'payphones', [4, 1]);
    removeActivity(m.content, 'payphones', 0);
  });
  expect(readMap(d.exportForGame()).content.jobs[0].phone).not.toBe(c.jobs[0].phone);
  d.edit((m) => {
    for (const g of ['jobs', 'races', 'frenzies', 'packages', 'payphones'] as const)
      removeActivity(m.content, g, 0);
  });
  expect(readMap(d.exportForGame()).content.payphones).toHaveLength(0);
});

import { checkTown } from '../examples/studio/curbsideChecks';
it('locates disconnected roads, unreachable jobs, bad starts and dense blocks', () => {
  const m = fresh().map;
  expect(checkTown(m)).toEqual([]);
  addActivity(m, 'jobs', [0, 125]);
  const e = structuredClone(m.roads.edges[0]);
  m.roads.nodes.push({ x: 45, z: 48, id: 'a' }, { x: 95, z: 48, id: 'b' });
  m.roads.edges.push({ ...e, id: 'spur', a: 'a', b: 'b' });
  placeLot(m, { x: -75, z: 3.5 });
  for (let i = 0; i < 151; i++) m.props.push({ kind: 'bench', scale: 1, x: i % 40, z: 10, heading: 0 });
  const issues = checkTown(m);
  expect(issues[0].text).toContain('building');
  expect(issues.some((v) => v.activity?.group === 'jobs' && v.point.z === 125)).toBe(true);
  expect(issues.some((v) => v.road === 'spur')).toBe(true);
  expect(issues.some((v) => v.text.includes('phone speed'))).toBe(true);
});

import { readFileSync, readdirSync } from 'node:fs';
import { newWarnings } from '../examples/studio/curbsideChecks';
import { outline, xy, snapToStreet } from '../examples/studio/curbsideMaker';
import type { MapFile } from '../examples/curbside-city/workshop/mapFile';
const road = (m: MapFile) => ({ ...m.roads.edges[0], id: '' });
const pts = (...p: [number, number][]) => p.map(xy);
it('draws a block that leaves a street and comes back to it, and refuses the same street twice', () => {
  const d = fresh();
  d.edit((m) => applyStreet(m, pts([-50, 0], [-50, -60], [40, -60], [40, 0]), road(m), 3));
  const m = readMap(d.exportForGame());
  expect(m.roads.edges).toHaveLength(4);
  const [a, b] = m.roads.nodes.slice(2).map((n) => n.id);
  expect(m.roads.edges.filter((e) => [e.a, e.b].includes(a) && [e.a, e.b].includes(b))).toHaveLength(2);
  expect(checkTown(m)).toEqual([]);
  expect(() => d.edit((n) => applyStreet(n, pts([-50, 0], [40, 0]), road(n), 3))).toThrow(/share a road/);
  expect(() => d.edit((n) => applyStreet(n, pts([-50, 0], [0, 2], [40, 0]), road(n), 3))).toThrow(/share a road/);
});
it('joins an end drawn on the carriageway, and an existing junction close by', () => {
  const d = fresh();
  // Zoomed in, the finger's reach is 1 m: the street is 16 m wide.
  d.edit((m) => applyStreet(m, pts([0, -6], [0, -60]), road(m), 1));
  expect(d.map.roads.edges).toHaveLength(3);
  expect(checkTown(d.map)).toEqual([]);
  expect(snapToStreet(d.map, { x: 40, z: -9 }, 1).point).toEqual({ x: 40, z: -9 });
  d.edit((m) => applyStreet(m, pts([-93, 0], [-93, -60]), road(m), 1));
  expect(d.map.roads.nodes).toHaveLength(5);
  expect(d.map.roads.edges.at(-1)!.a).toBe('west');
});

const maps = 'examples/public/assets/curbside/maps/';
const shipped = readdirSync(maps).map((f) => JSON.parse(readFileSync(maps + f, 'utf8')) as MapFile);
it('has nothing to say about a town as it ships, only about what an edit broke', () => {
  for (const m of shipped) expect(newWarnings(m, m), m.id).toEqual([]);
  const m = structuredClone(shipped.find((s) => s.id === 'palmera')!);
  addActivity(m, 'packages', [0, 0]);
  addActivity(m, 'jobs', [9000, 0]);
  expect(newWarnings(m, shipped.find((s) => s.id === 'palmera')).map((w) => w.activity?.group)).toEqual(['jobs']);
});
it('keeps every shipped outline that was only opened, and lets its corners move', () => {
  for (const m of shipped)
    for (const { id, poly } of [...m.surfaces, ...m.areas]) {
      expect(outline(poly.map(xy), poly), m.id + ' ' + id).toBe(poly);
      const moved = poly.map(xy);
      moved[0].x += 0.2;
      expect(() => outline(moved, poly), m.id + ' ' + id).not.toThrow();
    }
  expect(() => outline(pts([0, 0], [25, 25], [25, 0], [0, 25]), [[0, 0], [25, 0], [25, 25], [0, 25]])).toThrow(/crosses/);
});

import { StreetPlan } from '../examples/studio/curbsidePlan';
it('leaves a tapped dot where it is and drags it by as much as the finger moves', () => {
  const host = { map: () => fresh().map, draw: () => {}, unit: () => 1 };
  const plan = new StreetPlan({ hidden: false } as HTMLElement, host as never) as unknown as {
    points: { x: number; z: number }[];
    down: StreetPlan['down'];
    move: StreetPlan['move'];
  };
  plan.points = pts([0, -40], [60, -40]);
  plan.down(1, { x: 9, z: -40 });
  plan.move(1, { x: 11, z: -40 });
  plan.move(1, { x: 11, z: -40 }, true);
  expect(plan.points[0]).toEqual({ x: 0, z: -40 });
  plan.down(1, { x: 9, z: -40 });
  plan.move(1, { x: 29, z: -45 });
  plan.move(1, { x: 11, z: -45 }, true);
  expect(plan.points[0]).toEqual({ x: 2, z: -45 });
});

import { jobAtPhone } from '../examples/curbside-city/phoneJobs';
it('rings each phone with its own jobs, in turn once they are done', () => {
  const jobs = [
    { id: 'j1', phone: 'a' },
    { id: 'j2', phone: 'b' },
    { id: 'j3', phone: 'b' },
    { id: 'j4', phone: 'b', arc: 'night' },
    { id: 'j5', phone: '', direct: true },
  ].map((j) => ({ title: j.id, reward: 1, steps: [], ...j }));
  const at = (phone: string, done: string[], replays = 0, night = false) =>
    jobAtPhone(jobs, phone, done, replays, (arc) => (arc === 'night') === night)?.id;
  expect(at('a', [])).toBe('j1');
  expect(at('b', [])).toBe('j2');
  expect(at('b', ['j2'])).toBe('j3');
  expect(at('b', [], 0, true)).toBe('j4');
  expect([0, 1, 2].map((n) => at('b', ['j2', 'j3'], n))).toEqual(['j2', 'j3', 'j2']);
  expect(at('a', [], 0, true)).toBe('j1');
  expect(at('c', [])).toBeUndefined();
});

import { clearTestDrive, customSaves, showcaseSaves } from '../examples/curbside-city/workshop/saves';
it('starts a test drive afresh with its settings, away from every played save', () => {
  const held = new Map<string, string>();
  const store = {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
    key: (i: number) => [...held.keys()][i] ?? null,
    get length() {
      return held.size;
    },
  };
  const test = showcaseSaves + customSaves('town-quay', true),
    own = showcaseSaves + customSaves('town-quay', false),
    campaign = showcaseSaves + 'fresnel-curbside-v5';
  for (const p of [test, own]) held.set(p + 'fresnel-curbside-v5', '{"v":5,"data":{"cash":9,"passedJobs":["job1"],"settings":{"sound":false}}}');
  held.set(test + 'curbside.save', '{}');
  held.set(test + 'curbside.player', '{}');
  held.set(campaign, 'mine');
  const played = held.get(own + 'fresnel-curbside-v5');
  clearTestDrive(store);
  expect([...held.keys()].sort()).toEqual([campaign, test + 'fresnel-curbside-v5', own + 'fresnel-curbside-v5'].sort());
  expect(held.get(own + 'fresnel-curbside-v5')).toBe(played);
  expect(JSON.parse(held.get(test + 'fresnel-curbside-v5')!)).toEqual({ v: 5, data: { settings: { sound: false } } });
});

import { LOAD_SIZES, roadMetresOf, streetLoad } from '../examples/curbside-city/tierSizes';
import { RoadGraph } from '../src/ai/roadGraph';
it('fills a short street with a few people, and the published places as before', () => {
  // As the game measures it: on the graph the cars drive.
  const metres = (m: MapFile) => roadMetresOf(RoadGraph.fromNetwork(m.roads.nodes, m.roads.edges).edges);
  expect(metres(fresh().map)).toBeCloseTo(190);
  expect(streetLoad(LOAD_SIZES.full, metres(fresh().map))).toEqual({ crowd: 13, parked: 13 });
  for (const m of shipped)
    for (const { crowd, parked } of [LOAD_SIZES.full, LOAD_SIZES.phone])
      expect(streetLoad({ crowd, parked }, metres(m)), m.id).toEqual({ crowd, parked });
});

import { call, timeLimit, police, type StoryStep } from '../examples/studio/curbsideStory';
it('keeps five steps, limits, required cars, a call, police and closing dialogue in one playable file', () => {
  const doc = fresh();
  doc.edit((m) => {
    addActivity(m, 'jobs', [10, 0]);
    const job = m.content.jobs[0];
    const s: StoryStep = { kind: 'enter', text: 'Take a car', archetype: 'sedan' };
    timeLimit(s, 40);
    call(s, 0, { who: 'Dispatch', text: 'Find the sedan.' });
    police(s, 2);
    job.steps = [
      s,
      { kind: 'loseHeat', text: 'Get clear' },
      ...job.steps,
      { kind: 'survive', text: 'Wait', seconds: 5 },
      { kind: 'deliver', text: 'Deliver', x: 30, z: 0 },
    ];
    job.outro = [{ who: 'Dispatch', text: 'We are even.' }];
  });
  const job = readMap(doc.exportForGame()).content.jobs[0];
  expect(job.steps.length).toBe(5);
  expect(job.steps[0]).toMatchObject({
    archetype: 'sedan',
    timer: 40,
    start: [
      { do: 'say', lines: [{ who: 'Dispatch', text: 'Find the sedan.' }] },
      { do: 'wanted', stars: 2 },
    ],
  });
  expect(job.outro).toEqual([{ who: 'Dispatch', text: 'We are even.' }]);
});
it('removes a call or police cue without changing the other step actions', () => {
  const s: StoryStep = { kind: 'loseHeat', start: [{ do: 'scene' }] };
  police(s, 1);
  call(s, 0, { who: 'Dispatch', text: 'Go' });
  police(s, 0);
  police(s, -1);
  call(s, 0);
  expect(s.start).toEqual([{ do: 'scene' }]);
  expect(() => timeLimit(s, -1)).toThrow();
});

import { testDriveFile } from '../examples/studio/curbsideDrive';
it('plays the chosen race first without rewriting the source', () => {
  const doc = fresh();
  const edges = RoadGraph.fromNetwork(doc.map.roads.nodes, doc.map.roads.edges).edges;
  expect(streetLoad(LOAD_SIZES.phone, roadMetresOf(edges))).toEqual({ parked: 13, crowd: 13 });
  doc.edit((m) => {
    for (const x of [0, 20, 40]) addActivity(m, 'races', [x, 3]);
  });
  const original = doc.export();
  const sorted = readMap(testDriveFile(original, 1));
  expect(sorted.content.races.map((r) => r.id)).toEqual(['race2', 'race3', 'race1']);
  expect(doc.exportForGame()).toEqual(original);
  expect(testDriveFile(original, 0)).toEqual(original);
});

import { townModel, placeModel, modelSize, modelCost, deleteModel } from '../examples/studio/townModels';
it('keeps one checked model across copies, undo, export and reopen', () => {
  const bytes = Uint8Array.from(readFileSync('examples/public/studio-samples/trail-windmill.glb')).buffer;
  const asset = townModel('Windmill', bytes),
    doc = fresh(),
    before = doc.export();
  doc.edit((m) => {
    placeModel(m, asset, 15, 12);
    placeModel(m, asset, 30, 12, m.townModels![0]);
    m.townModels![1].heading = 1;
  });
  const again = new CurbsideDocument(doc.exportForGame());
  expect(again.map.modelSources?.length).toBe(1);
  expect(again.map.townModels?.[1]).toMatchObject({ solid: true, heading: 1 });
  expect(modelCost(again.map).triangles).toBe(modelSize(asset).triangles * 2);
  expect(() =>
    again.edit((m) => {
      m.modelSources![0].id = 'broken';
    }),
  ).toThrow(/Damaged/);
  expect(() =>
    again.edit((m) => {
      m.townModels![1].scale = 0;
    }),
  ).toThrow(/scale/);
  again.edit((m) => {
    deleteModel(m, 0);
    deleteModel(m, 0);
  });
  expect(again.map.modelSources).toBeUndefined();
  again.history(false);
  expect(again.map.townModels).toHaveLength(2);
  doc.history(false);
  expect(doc.export()).toEqual(before);
});

import { dispatcher } from '../examples/studio/townDispatch';
import type { ActiveMissionSnapshot } from '../examples/curbside-city/missions';
it('runs custom town cues once per step and reopens a timed-out job without paying it', () => {
  const calls: string[] = [];
  const first: StoryStep = { kind: 'enter', archetype: 'van', timer: 15, timeout: 'Missed the ferry' };
  call(first, 0, { who: 'Quay', text: 'Find the van' });
  police(first, 2);
  const second: StoryStep = { kind: 'goto' };
  police(second, 0);
  const snap: ActiveMissionSnapshot = {
    job: { id: 'quay', title: 'Delivery', reward: 50, steps: [first, second] },
    stepIdx: 0,
    stepText: '',
    goalText: '',
    targetPos: null,
    progress: 0,
    goal: 1,
    timer: 0,
    dialogue: [],
  };
  const tick = dispatcher({
    getActiveJob: () => snap,
    triggerPayphoneJob(id) {
      calls.push('retry ' + id);
      return true;
    },
    applyArchetypeVehicle(id) {
      calls.push(id);
    },
    simulateCrossingWanted(s) {
      calls.push('police ' + s);
    },
    setHeat(s) {
      calls.push('heat ' + s);
    },
  });
  expect(tick()).toContain('Quay · Find the van');
  snap.timer = 10;
  expect(tick()).toBe('5 s');
  expect(tick()).toBe('5 s');
  snap.timer = 15;
  expect(tick()).toBe('Missed the ferry');
  tick();
  expect(calls).toEqual(['van', 'police 2', 'retry quay']);
  snap.timer = 0;
  tick();
  snap.stepIdx = 1;
  tick();
  tick();
  expect(calls.slice(3)).toEqual(['van', 'police 2', 'heat 0']);
});

it('says of every race gate that no car can reach where it stands, and leads to it', () => {
  for (const m of shipped)
    expect(checkTown(m).filter((w) => w.activity?.group === 'races' || w.text.includes('race')), m.id).toEqual([]);
  const m = fresh().map;
  // A road of its own, joined to nothing, and a park right beside the street.
  const e = structuredClone(m.roads.edges[0]);
  m.roads.nodes.push({ x: 45, z: 48, id: 'a' }, { x: 95, z: 48, id: 'b' });
  m.roads.edges.push({ ...e, id: 'spur', a: 'a', b: 'b' });
  m.surfaces.push({ ...m.surfaces[0], id: 'green', kind: 'park', poly: [[-60, 14], [-20, 14], [-20, 40], [-60, 40]] });
  m.surfaces.push({ ...m.surfaces[0], id: 'pond', kind: 'water', poly: [[0, 14], [20, 14], [20, 40], [0, 40]] });
  placeLot(m, { x: -75, z: 20 });
  const { x, z } = m.lots.at(-1)!;
  const { x: sx, z: sz } = m.places.spawn;
  addActivity(m, 'races', [sx + 20, sz]);
  const gates: [number, number][] = [[sx, sz], [0, 0], [0, 10.5], [-40, 20], [10, 20], [x, z], [70, 48], [9000, 0]];
  m.content!.races![0].points = gates;
  const said = checkTown(m).filter((w) => w.activity?.group === 'races');
  expect(said.map((w) => [w.activity!.gate, w.text.split(' · ')[1].split(',')[0]])).toEqual([
    [3, 'off the road'],
    [4, 'in the water'],
    [5, 'inside a building'],
    [6, 'on a road that is not joined to the start'],
    [7, 'off the land'],
  ]);
  expect(said.map((w) => w.text.split(' · ')[0]).slice(-2)).toEqual(['Seafront sprint gate 6', 'Seafront sprint finish']);
  for (const w of said) expect(w.point).toEqual(xy(gates[w.activity!.gate]));
});
