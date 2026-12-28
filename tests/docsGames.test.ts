/** What the pages "Change a Curbside town", "Make a town of your own" and "Make a TETHER arena" tell the reader to do, done here. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapFile } from '../examples/curbside-city/workshop/mapFile';
import { encodeMap, readMap } from '../examples/curbside-city/workshop/roads';
import { checkTown } from '../examples/studio/curbsideChecks';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { applyStreet, newCurbsideTown, placeLot, setLotKind } from '../examples/studio/curbsideMaker';
import { addActivity, jobStep } from '../examples/studio/curbsideTasks';
import { call, timeLimit } from '../examples/studio/curbsideStory';
import { publishedArena } from '../examples/studio/arenas/publish';
import { activityHelp } from '../examples/studio/activityHelp';
import { stepTypes } from '../examples/studio/curbsideTasks';
import { switchKind } from '../examples/studio/jobFields';
import { modelLimit, modelsPerTown } from '../examples/studio/townModels';
import { pictureLimit } from '../examples/studio/modelPictures';
import { blankMap, buildMap, docFromMap, KIND_HEIGHTS, PICKUP_RESPAWN, setMirror, setMode, type EBox, type EPickup } from '../examples/tethered/src/editor/doc';
import { runPlaytest } from '../examples/tethered/src/editor/playtest';
import { validateMap as validate } from '../examples/tethered/src/editor/validate';
import type { GameMap } from '../examples/tethered/src/sim/map';
import { mapToJSON, parseMap } from '../examples/tethered/src/sim/mapio';

describe('docs/games/change-a-town.md', () => {
  const page = readFileSync('docs/games/change-a-town.md', 'utf8');
  const source = readFileSync('examples/public/assets/curbside/maps/sterling.json', 'utf8');
  const before: MapFile = JSON.parse(source);

  it('counts what is in Port Sterling', () => {
    expect(page).toContain(`${before.lots.length} buildings, ${before.props.length} street props and ${before.roads.nodes.length} junctions`);
    expect(before.props.some((p) => p.kind === 'bench'), 'the page says there is no bench yet').toBe(false);
  });

  it('changes the town as the page does, and nothing else', () => {
    const doc = new CurbsideDocument(source);
    const at = (kind: string, x: number, z: number) => doc.map.props.findIndex((p) => p.kind === kind && p.x === x && p.z === z);
    const shop = doc.map.lots.findIndex((l) => l.id === 'unit15');
    expect(doc.map.lots[shop]).toMatchObject({ kind: 'shop', h: 6 });
    doc.edit((m) => void (m.lots[shop].h = 9));
    for (const x of [-236, -244]) doc.edit((m) => void m.props.push({ kind: 'bench', x, z: -107, heading: 0, scale: 1 }));
    const hydrant = at('hydrant', -219, -106);
    expect(hydrant).toBeGreaterThanOrEqual(0);
    doc.edit((m) => void m.props.splice(hydrant, 1));
    doc.edit((m) => void Object.assign(m.places!.spawn!, { x: -280, z: -98 }));

    const text = doc.exportForGame(), after: MapFile = JSON.parse(text);
    expect(() => readMap(text)).not.toThrow();
    expect(after.props.length).toBe(before.props.length + 1);
    expect(after.places!.spawn).toEqual({ ...before.places!.spawn, x: -280 });
    expect(after.roads).toEqual(before.roads);
    expect(after.lots.filter((l, i) => JSON.stringify(l) !== JSON.stringify(before.lots[i])).map((l) => l.id)).toEqual(['unit15']);

    // "Original" is the file as it was; undo gets there too.
    while (doc.canUndo) doc.history(false);
    expect(doc.exportForGame()).toBe(source);
  });
});

describe('docs/games/make-a-town.md', () => {
  const page = readFileSync('docs/games/make-a-town.md', 'utf8');

  it('makes the town of the page, and the check finds nothing to say', () => {
    const doc = new CurbsideDocument(encodeMap(newCurbsideTown('Gull Point', () => false)));
    expect(page).toContain(`\`${doc.map.id}.json\``);
    expect(doc.map.roads.edges).toHaveLength(1);
    expect(doc.map.places!.spawn!.heading, 'the car points to the right').toBeCloseTo(Math.PI / 2);
    const corners = [[-40, 0], [-40, -60], [50, -60], [50, 0]].map(([x, z]) => ({ x, z }));
    doc.edit((m) => void applyStreet(m, corners, { ...m.roads.edges[0], id: '' }, 3));
    doc.edit((m) => {
      placeLot(m, { x: 5, z: -76 });
      setLotKind(m.lots.at(-1)!, 'shop');
    });
    expect(doc.map.content?.payphones ?? []).toHaveLength(0);
    doc.edit((m) => {
      addActivity(m, 'jobs', [5, -60]);
      m.content.jobs[0].steps.push(jobStep('goto', [80, 3]));
    });
    const town = readMap(doc.exportForGame());
    expect(town.roads.edges, 'joined to the street at both ends').toHaveLength(4);
    expect(town.content.payphones, 'the page says the phone comes by itself').toHaveLength(1);
    expect(town.content.jobs[0].steps).toHaveLength(2);
    expect(checkTown(town)).toEqual([]);

    // The talk and the deadline of the page.
    doc.edit((m) => {
      const job = m.content.jobs[0];
      (job.intro ??= []).push({ who: 'Dispatch', text: 'Ready for the next stop?' });
      call(job.steps[1], 0, { who: 'Dispatch', text: 'Keep moving.' });
      timeLimit(job.steps[1], 60);
      job.steps[1].timeout = 'Missed the ferry';
    });
    const told = readMap(doc.exportForGame());
    expect(told.content.jobs[0].steps[1]).toMatchObject({ timer: 60, timeout: 'Missed the ferry' });
    expect(checkTown(told)).toEqual([]);
  });

  it('gives the limits for models that Studio holds to', () => {
    expect(page).toContain(`${modelLimit / 1e6} MB`);
    expect(page).toContain(`${pictureLimit.toLocaleString('en-US')} pixels`);
    expect(page).toContain(`${modelsPerTown} different ones`);
    expect(page).toContain(`There are ${['ten', 'eleven', 'twelve', 'thirteen'][stepTypes.length - 10]} kinds`);
  });
});

describe('docs/games/jobs-and-races.md', () => {
  const page = readFileSync('docs/games/jobs-and-races.md', 'utf8');
  const rows = (after: string) =>
    page.split(after)[1].split('\n\n')[1].split('\n').slice(2).map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()));

  it('explains every field with the words of the panel', () => {
    const guide = Object.fromEntries(page.split('| Field | How to use it |')[1].split('\n\n')[0].split('\n').slice(2).map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim())));
    expect(guide).toEqual(activityHelp);
  });

  it('explains every kind of step, and a new kind keeps the rest of the step', () => {
    expect(rows('**Step type** says').map(([kind]) => kind).sort()).toEqual([...stepTypes].sort());
    const job = { id: 'a', title: 'A', reward: 1, steps: [{ kind: 'goto' as const, text: '', x: 0, z: 0, timer: 9, start: [{ do: 'say' as const, lines: [] }], fail: [{ reason: 'Lost' }] }] };
    switchKind(job as unknown as Parameters<typeof switchKind>[0], 0, 'mayhem', [0, 0]);
    expect(job.steps[0]).toMatchObject({ kind: 'mayhem', timer: 9, start: [{ do: 'say' }], fail: [{ reason: 'Lost' }] });
  });
});

describe('docs/games/make-an-arena.md', () => {
  const page = readFileSync('docs/games/make-an-arena.md', 'utf8');
  /** The arena drawn as the page says, exported from the designer in a browser. */
  const text = readFileSync('tests/fixtures/twin-decks.json', 'utf8');
  const validateMap = (map: GameMap) => validate(map).issues;
  /** The page's steps, without the pointer. */
  const drawn = (ammo: [number, number, number], pad: boolean) => {
    const d = docFromMap(blankMap('custom:twin-decks', 'Twin Decks'));
    expect([d.mirrorX, d.mirrorZ]).toEqual([true, true]);
    const box = (kind: EBox['kind'], x0: number, z0: number, x1: number, z1: number) =>
      d.boxes.push({ uid: d.nextUid++, kind, team: -1, min: { x: x0, y: 0, z: z0 }, max: { x: x1, y: KIND_HEIGHTS[kind][1], z: z1 } });
    box('wall', -1, -6, 1, 6);
    box('cover', 9, 8, 11, 14);
    box('crate', 15, 3, 19, 7);
    box('pillar', 22, 6, 24, 8);
    box('deck', 26, 14, 36, 24);
    for (const z of [4, 8]) d.spawns.push({ uid: d.nextUid++, team: 1, pos: { x: 35, y: 0, z }, yaw: Math.PI / 2 });
    const pickups: [EPickup['kind'], [number, number, number]][] = [['health', [13, 0, 11]], ['armour', [31, 3, 19]], ['ammo', ammo]];
    for (const [kind, [x, y, z]] of pickups) d.pickups.push({ uid: d.nextUid++, kind, pos: { x, y, z }, respawn: PICKUP_RESPAWN[kind] });
    if (pad) d.pads.push({ uid: d.nextUid++, zone: { min: { x: 19, y: -0.1, z: 18 }, max: { x: 21, y: 0.3, z: 20 } }, launch: { x: 8, y: 14, z: 0 } });
    return buildMap(d).map;
  };

  it('finds the mistake the page shows, and nothing once it is mended', () => {
    const wrong = validateMap(drawn([17, 2.2, 5], true)).filter((one) => one.sev === 'error').map((one) => one.msg);
    expect(wrong).toHaveLength(4); // One, and its three copies.
    expect(wrong.some((msg) => page.replace(/\n/g, ' ').includes(msg)), wrong.join('\n')).toBe(true);
    // Without the jump pad nobody gets onto the decks either.
    expect(validateMap(drawn([6, 0, 16], false)).filter((one) => /armour/.test(one.msg))).toHaveLength(4);
    expect(validateMap(parseMap(JSON.parse(text)))).toEqual([]);
  });

  it('puts the file in the game where the page says, under one name everywhere', () => {
    const [, from, key] = /change the `id` from `([\w:-]+)` to `([\w-]+)`/.exec(page)!;
    expect(JSON.parse(text).id).toBe(from);
    expect(/^[a-z][a-z0-9-]*$/.test(key)).toBe(true);
    const [, make, file] = /`import (\w+) from '\.\/maps\/([\w-]+)\.json' with \{ type: 'json' \};`/.exec(page)!;
    expect(file).toBe(key);
    expect(page).toContain(`\`'${key}': ${make}\` to \`layouts\``);
    expect(page).toContain(`\`'${key}': { name: '${JSON.parse(text).name}' }\` to \`MAP_META\``);
    expect(page).toContain(`?map=${key}\``);
    // The places the page names are where they were.
    expect(readFileSync('examples/studio/arenas/stock.ts', 'utf8')).toMatch(/import yard from '\.\/maps\/yard\.json' with \{ type: 'json' \};[^]*const layouts = \{/);
    expect(readFileSync('examples/tethered/src/sim/map.ts', 'utf8')).toContain('export const MAP_META');
    expect(readFileSync('tests/tethered/navExact.test.ts', 'utf8')).toContain('const GOLDEN');
  });

  it('lets a private room take the arena, with the look and the weapons the page sets', () => {
    const map = parseMap(JSON.parse(text));
    const look = { night: true, dressing: 'array', lanes: false, darkScore: true, openAir: false } as const;
    const hosted = publishedArena(mapToJSON({ ...map, look, arsenal: { carbine: { damage: 31 } } }));
    expect(hosted).toMatchObject({ id: 'custom:twin-decks', look, arsenal: { carbine: { damage: 31 } } });
    expect(page).toContain('Set the damage of the Pulse Carbine to 31');
  });

  it('makes a stage of every generator and console, from the left, with every spawn', () => {
    const d = docFromMap(blankMap('custom:assault', 'Assault'));
    setMirror(d, 'x', false);
    setMirror(d, 'z', false);
    for (const [kind, x] of [['console', 20], ['generator', 0]] as const) d.boxes.push({ uid: d.nextUid++, kind, team: -1, min: { x, y: 0, z: -1 }, max: { x: x + 2, y: KIND_HEIGHTS[kind][1], z: 1 } });
    setMode(d, 'assault');
    const { map } = buildMap(d);
    expect(map.assault!.stages.map((s) => s.objective.kind)).toEqual(['generator', 'console']);
    expect(validateMap(map).filter((one) => one.sev === 'error')).toEqual([]);
  });

  it('is the arena in the file, and bots play it from both sides', () => {
    const map = parseMap(JSON.parse(text));
    const sorted = (m: GameMap) => [m.boxes, m.spawns.flat(), m.pickups, m.pads].map((list) => list.map((one) => JSON.stringify(one)).sort());
    expect(sorted(map)).toEqual(sorted(parseMap(JSON.parse(mapToJSON(drawn([6, 0, 16], true))))));
    const { score, padUses } = runPlaytest(map, { seconds: 60, difficulty: 'normal', teamSize: map.teamSize, seed: 1 });
    expect(Math.min(...score)).toBeGreaterThan(0);
    expect(padUses).toBeGreaterThan(0);
  });
});
