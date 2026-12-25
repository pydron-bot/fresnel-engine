/** Merging what the two games' own editors made: Curbside maps, TETHER arenas and unfinished arenas. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { teamStore } from './helpers/team';
import { merge, snapshot, contents } from '../examples/studio/team/review';
import type { Answers } from '../examples/studio/team/fields';
import type { MapFile } from '../examples/curbside-city/workshop/mapFile';
import { addStage, buildMap, docFromMap, setMode, type EditorDoc } from '../examples/tethered/src/editor/doc';
import { makeMap } from '../examples/tethered/src/sim/map';
import { mapToData } from '../examples/tethered/src/sim/mapio';
import { readProjectArchive, writeProjectArchive, type GameProject } from 'fresnel-engine/experimental';

async function edits<T>(kind: string, start: T, ours: (d: T) => void, theirs: (d: T) => void) {
  const base = await teamStore().create('Maps');
  let id = '';
  await base.commit('Add', async (d) => void (id = await d.add(kind, 'Lake', structuredClone(start))));
  const copies: GameProject[] = [];
  for (const edit of [ours, theirs]) {
    const p = await teamStore().add(base.contents());
    const data = (await p.read(id)) as T;
    edit(data);
    await p.commit('Edit', (d) => d.write(id, data));
    copies.push(p);
  }
  const all = await Promise.all([base, ...copies].map((p) => snapshot(p.contents())));
  return {
    id,
    review: (answers?: Answers) => merge(all[0], all[1], all[2], answers),
    /** The result opens in Studio, which checks every document. */
    async opens(answers?: Answers) {
      const review = await merge(all[0], all[1], all[2], answers);
      const { blob } = await writeProjectArchive(contents(review.result, copies.map((p) => p.contents())));
      const store = teamStore();
      return JSON.parse(await (await readProjectArchive(blob, { kinds: store.kinds })).text(id)) as T;
    },
  };
}
const lake: MapFile = JSON.parse(readFileSync('tests/fixtures/formats/curbside-map-v1.json', 'utf8'));

it('does not leave a road leading to a junction the other person deleted', async () => {
  const [first] = lake.roads.edges,
    gone = lake.roads.nodes.find((n) => n.id !== first.a && n.id !== first.b)!.id;
  const both = await edits(
    'curbside-map',
    lake,
    (d) => {
      d.roads.edges = d.roads.edges.filter((e) => e.a !== gone && e.b !== gone);
      d.roads.nodes = d.roads.nodes.filter((n) => n.id !== gone);
    },
    (d) => void d.roads.edges.push({ ...first, id: 'shortcut', b: gone }),
  );
  const { questions } = await both.review();
  expect(questions).toHaveLength(1);
  expect(questions[0].message).toMatch(/do not fit together/);
  for (const side of ['ours', 'theirs'] as const) {
    const answers = { [questions[0].path]: side };
    expect((await both.review(answers)).issues).toEqual([]);
    expect((await both.opens(answers)).roads.nodes.some((n) => n.id === gone)).toBe(side === 'theirs');
  }
});

const at = (x: number, kind = 'streetlamp') => ({ kind, x, z: 0, heading: 0 }) as MapFile['props'][number];
it('keeps the street lamps both put up, moved and took away', async () => {
  const start = { ...lake, props: [at(1), at(2), at(3), at(4)] };
  const both = await edits<MapFile>(
    'curbside-map',
    start,
    (d) => void d.props.splice(0, 1, at(10), at(11)),
    (d) => {
      d.props[3] = at(5);
      d.props.splice(1, 1);
      d.props.push(at(10), at(12));
    },
  );
  const { questions, changes } = await both.review();
  expect(questions).toEqual([]);
  expect((await both.opens()).props.map((p) => p.x).sort((a, b) => a - b)).toEqual([3, 5, 10, 11, 12]);
  // Against this project: two moved or gone, two new. Not every lamp after the first gap.
  expect(changes.map((c) => c.message)).toEqual(['Removed', 'Removed', 'Added', 'Added'].map((verb) => verb + ' Lake · props · streetlamp'));
  // The same lamp taken away by both is gone. Moved by both, or moved by one and taken away by the other, is a question.
  const gone = await edits<MapFile>('curbside-map', start, (d) => void d.props.splice(0, 2), (d) => void d.props.splice(1, 2));
  expect((await gone.review()).questions).toEqual([]);
  expect((await gone.opens()).props.map((p) => p.x)).toEqual([4]);
  const moved = await edits<MapFile>('curbside-map', start, (d) => void d.props.splice(0, 1, at(20)), (d) => void d.props.splice(0, 1));
  expect((await moved.review()).questions).toHaveLength(1);
});

const arena = docFromMap(makeMap('foundry'));
it('keeps what two people added to an unfinished arena, and hands out no number twice', async () => {
  const pos = { x: 0, y: 3, z: 0 };
  const add = (d: EditorDoc, name: string, x: number) => {
    const uid = d.nextUid++,
      stage = d.nextUid++;
    d.boxes.push({ uid, name, kind: 'generator', team: 1, min: { x, y: 0, z: 0 }, max: { x: x + 1, y: 1, z: 1 }, stages: [stage] });
    d.stages.push({ uid: stage, name, time: 60, box: uid, objName: name, pos });
    d.gates.push({ uid: d.nextUid++, min: { ...pos }, max: { x: 1, y: 4, z: 1 }, opens: stage });
  };
  const both = await edits<EditorDoc>(
    'tether-session',
    arena,
    (d) => {
      d.boxes.splice(0, 1);
      add(d, 'North', 5);
    },
    (d) => {
      d.boxes[1].max.y += 1;
      add(d, 'South', -5);
      d.lamps.push({ uid: d.nextUid++, pos });
    },
  );
  expect((await both.review()).questions).toEqual([]);
  const doc = await both.opens();
  expect(doc.boxes.slice(0, -2).map((b) => b.uid)).toEqual(arena.boxes.slice(1).map((b) => b.uid));
  expect(doc.boxes[0].max.y).toBe(arena.boxes[1].max.y + 1);
  expect(doc.lamps).toHaveLength(arena.lamps.length + 1);
  for (const name of ['North', 'South']) {
    const box = doc.boxes.find((b) => b.name === name)!,
      stage = doc.stages.find((s) => s.name === name)!;
    expect(stage.box).toBe(box.uid);
    expect(box.stages).toEqual([stage.uid]);
    expect(doc.gates.filter((g) => g.opens === stage.uid)).toHaveLength(1);
  }
  const uids = [doc.boxes, doc.stages, doc.gates, doc.lamps].flat().map((v) => v.uid);
  expect(new Set(uids).size).toBe(uids.length);
  expect(Math.max(...uids)).toBeLessThan(doc.nextUid);

  // The same box resized by both is one question. It is never half of each.
  const same = await edits<EditorDoc>('tether-session', arena, (d) => void (d.boxes[0].max.y = 9), (d) => void (d.boxes[0].min.y = -9));
  const { questions } = await same.review();
  expect(questions).toHaveLength(1);
  expect((await same.opens({ [questions[0].path]: 'theirs' })).boxes[0]).toEqual({ ...arena.boxes[0], min: { ...arena.boxes[0].min, y: -9 } });
});

it('does not leave a gate opening at another stage when one person put a stage in front', async () => {
  const session = structuredClone(arena);
  setMode(session, 'assault');
  for (const name of ['Yard', 'Core']) {
    const uid = session.nextUid++;
    session.boxes.push({ uid, kind: 'generator', team: 1, min: { x: 5, y: 0, z: 0 }, max: { x: 6, y: 1, z: 1 } });
    addStage(session, uid);
    session.stages.at(-1)!.name = name;
  }
  for (const s of session.spawns) s.stages = session.stages.map((x) => x.uid);
  const map = JSON.parse(JSON.stringify(mapToData(buildMap(session).map)));
  expect(map.assault.stages).toHaveLength(2);
  const both = await edits<typeof map>(
    'tether-map',
    map,
    (d) => void d.assault.stages.unshift({ ...structuredClone(d.assault.stages[0]), name: 'Gatehouse' }),
    (d) => void d.assault.gates.push({ box: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 4, z: 1 } }, opensAt: 1 }),
  );
  const { questions } = await both.review();
  expect(questions).toHaveLength(1);
  expect(questions[0].label).toMatch(/Stages, gates and bases/);
});
