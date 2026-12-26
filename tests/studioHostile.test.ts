/** Projects from strangers: code that tries to leave its interpreter, files with more in them than they may have, broken saves. */
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Object3D } from 'three';
import {
  EntityEditor,
  firstImport,
  MemoryProjectBackend,
  projectRef,
  readProjectArchive,
  setPart,
  partOf,
  writeProjectArchive,
  type GameProject,
} from 'fresnel-engine/experimental';
import { compile } from '../examples/studio/behavior/compiler';
import { bind } from '../examples/studio/behavior/bind';
import { BARRIER_SQUARES, playBehaviors, SCENE_STEPS, STEPS, tick } from '../examples/studio/behavior/runtime';
import { gateSource, type BehaviorFile, type Program } from '../examples/studio/behavior/document';
import { keyGate } from '../examples/studio/behavior/sample';
import { workspaceStore } from '../examples/studio/project/kinds';
import { studioTypes } from '../examples/studio/project/components';
import { prepareGame } from '../examples/studio/publish/game';
import { buildSite, presets } from '../examples/studio/publish/site';
import { setups } from '../examples/studio/motion/models';
import { walkingGraph, checkMotion, seatHeight } from '../examples/studio/motion/document';
import { readBvh } from '../examples/studio/motion/borrow';
import { park } from '../examples/studio/motion/sample';
import { walker } from '../examples/studio/motion/runtime';
import { addPass } from '../examples/studio/mission/pass';
import { Journey } from '../examples/studio/mission/journey';
import type { MissionGame } from '../examples/studio/mission/session';
import { compare, merge, snapshot } from '../examples/studio/team/review';
import { mergeLines, edits } from '../examples/studio/team/code';
import { nodes, type Item } from '../examples/studio/shell/document';
import { entityLayout } from '../examples/studio/shell/entityLayout';
import { box } from '../src/experimental/scene';
import { CollisionWorld } from '../src/physics/collision';

const body = (code: string) =>
  'export const fields = { n: 1, word: "a", on: true };\nexport function update(game: Game): void {\n' + code + '\n}';
const frame = () => ({ distance: 1, dt: 1 / 60, time: 1, state: 0, keys: new Set<string>() });
const bound = (program: Program) => ({ name: 'Gate', ref: 'gate', revision: '1', values: {}, program });
const project = () => workspaceStore(new MemoryProjectBackend()).create('Strange');
async function gate(p: GameProject) {
  let made!: Awaited<ReturnType<typeof keyGate>>;
  await new EntityEditor(p, studioTypes).edit('Gate', async (edit) => {
    made = await keyGate(edit);
  });
  return made;
}
/** The same project on several machines. */
async function copies(p: GameProject, n: number) {
  const { blob } = await writeProjectArchive(p.contents());
  return Promise.all(
    Array.from({ length: n }, async () => {
      const store = workspaceStore(new MemoryProjectBackend());
      return store.add(await readProjectArchive(blob, { kinds: store.kinds }));
    }),
  );
}
const bench = () => new Uint8Array(readFileSync('examples/public/studio-samples/park-bench.glb')).buffer as ArrayBuffer;

it.each([
  'window.alert(1);',
  'globalThis.x = 1;',
  'eval("1");',
  'new Function("return 1")();',
  'import("https://example.com/x.js");',
  'game.say(game.constructor);',
  'game.say(fields.constructor);',
  'game.say(fields.__proto__);',
  'game.say(fields.toString());',
  'game["lift"](1);',
  'game.say(fields["constructor"]);',
  'let key = "constructor"; game.say(fields[key]);',
  'game.lift?.(1);',
  'game?.lift(1);',
  'game!.lift(1);',
  'game.lift = 1;',
  'game.lift(...[1]);',
  'game.say(`${1}`);',
  'let f = () => 1;',
  'class A {}',
  'let x: any = 1;',
  'game.say(1 as any);',
  '// @ts-ignore\ngame.lift("x");',
  'delete game.state;',
  'for (;;) {}',
])('refuses code outside the language: %s', (code) => {
  expect(() => compile(body(code))).toThrow(/^Line \d+ · /);
});
it.each([
  'export const fields = { get a() { return 1 } };\nexport function update(game: Game): void {}',
  'export const fields = { ["a"]: 1 };\nexport function update(game: Game): void {}',
  'export const fields = { __proto__: 1 };\nexport function update(game: Game): void {}',
  'export const fields = { constructor: 1 };\nexport function update(game: Game): void {}',
  'export const fields = { a: 1 };\nexport function update(...game: Game): void {}',
  'export const fields = { a: 1 };\nexport async function update(game: Game): void {}',
  'export const fields = { a: 1 };\nexport function* update(game: Game): void {}',
  'export const fields = { a: 1 };\nexport function update(game: Game): void {}\ninterface Game { more: number }',
])('refuses anything but plain fields and one plain function (%#)', (source) => {
  expect(() => compile(source)).toThrow(/^Line \d+ · /);
});
it('refuses types that take the checker minutes, before it sees them', () => {
  const doubled = (steps: number) => {
    let type = '0';
    for (let i = steps; i > 0; i--) type = `\`\${A${i - 1}}\${A${i - 1}}\` extends infer A${i} extends string ? ${type} : 0`;
    return `"abcdefgh" extends infer A0 extends string ? ${type} : 0`;
  };
  const type = doubled(40);
  const t = performance.now();
  for (const code of [
    `if (game.hasKey<${type}>("x")) {}`,
    `game.lift<${type}>(1);`,
    `game.say<${type}>("x");`,
    `throw new Error<${type}>("x");`,
    `let x: ${type} = 1;`,
    `game.lift(1 as ${type});`,
    `game.lift(1 satisfies ${type});`,
    `game.lift(<${type}>1);`,
    `let f = <T extends ${type}>(x: T) => x;`,
    `let x: Array<${type}> = 1;`,
    `type X = ${type};`,
  ])
    expect(() => compile(body(code))).toThrow(/^Line \d+ · /);
  for (const source of [
    `export const fields: ${type} = {};\nexport function update(game: Game): void {}`,
    `export const fields = {};\nexport function update(game: Game<${type}>): void {}`,
    `export const fields = {};\nexport function update<T extends ${type}>(game: Game): void {}`,
    `export const fields = {};\nexport function update(game: Game): ${type} {}`,
    `export const fields = {};\nexport function update(@game.lift<${type}>(1) game: Game): void {}`,
  ])
    expect(() => compile(source)).toThrow(/^Line \d+ · /);
  expect(performance.now() - t).toBeLessThan(5000);
  expect(() => compile(body(`\ngame.lift<${type}>(1);`))).toThrow(/^Line 4 · Leave types out/);
  expect(compile(body('let a: number = 1; let b: string = "b"; let c: boolean = true; if (c) game.say(b + a);')).code.length).toBeGreaterThan(5);
});
it('remembers a script that does not compile', async () => {
  const compiler = await import('../examples/studio/behavior/compiler');
  const spy = vi.spyOn(compiler, 'compile');
  const p = await project();
  const { script, scene } = await gate(p);
  await p.commit('Break', (d) => d.write(script, { format: 'fresnel-behavior-v1', source: gateSource + '\nremember;' }));
  const resolved = await new EntityEditor(p, studioTypes).resolve(scene);
  const read = async (_: string, id: string) => p.read<BehaviorFile>(id);
  const messages: string[] = [];
  for (let i = 0; i < 3; i++) await bind(nodes(entityLayout(resolved)), resolved, p.manifest, read).catch((e) => messages.push(e.message));
  expect(messages).toHaveLength(3);
  expect(new Set(messages).size).toBe(1);
  expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
  spy.mockRestore();
});
it('spreads the work of turning wide barriers over later steps, and forgets none', () => {
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    getElementById: () => null,
    body: { append() {} },
  });
  try {
    const program = compile(body('game.turn(game.time * 90);'));
    const turning = (count: number, width: number) => {
      const collision = new CollisionWorld();
      const items = Array.from({ length: count }, (_, i) => ({ ...box('b' + i), barrier: [width, 2, 1], behavior: bound(program) }) as unknown as Item);
      const objects = new Map(items.map((n) => [n.id, new Object3D()]));
      const play = playBehaviors(items, (id) => objects.get(id), collision, vi.fn())!;
      let squares = 0;
      const most: number[] = [];
      const add = collision.addOrientedBox.bind(collision);
      const updated = new Set<string>();
      collision.addOrientedBox = (...a: Parameters<typeof add>) => {
        squares += (width / 16 + 1) ** 2;
        updated.add(a[0]);
        return add(...a);
      };
      const run = (steps: number) => {
        for (let i = 0; i < steps; i++) {
          squares = 0;
          play.step({ x: 1e6, z: 0 });
          most.push(squares);
        }
      };
      return { run, most, updated, objects, collision };
    };
    const wide = turning(128, 1000);
    wide.run(128 * 5);
    expect(Math.max(...wide.most)).toBeLessThanOrEqual(BARRIER_SQUARES + (1000 / 16 + 1) ** 2);
    expect(wide.most.reduce((a, b) => a + b) / wide.most.length).toBeLessThan(BARRIER_SQUARES * 1.1);
    expect(wide.updated.size).toBe(128);
    // An ordinary scene never waits: each stands where its block is, every step.
    const gates = turning(128, 4);
    gates.run(30);
    for (const [id, o] of gates.objects) expect((gates.collision.get(id) as { sin: number }).sin).toBeCloseTo(Math.sin(o.rotation.y));
  } finally {
    vi.unstubAllGlobals();
  }
});
it('keeps names of the language as plain names', () => {
  expect(tick(bound(compile(body('let __proto__ = 1; let constructor = 2; game.lift(__proto__ + constructor);'))), frame()).lift).toBe(3);
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
});
it('ends very deep and very long programs with a line, at the same size on every machine', () => {
  const deep = [
    'game.lift(' + '('.repeat(7000) + '1' + ')'.repeat(7000) + ');',
    'if (' + '!'.repeat(15000) + 'true) {}',
    '{'.repeat(7500) + '}'.repeat(7500),
    'game.lift(1' + '+1'.repeat(7000) + ');',
    'let a: ' + 'A<'.repeat(4000) + 'A' + '>'.repeat(4000) + ' = 1;',
    'x = ' + 'a?('.repeat(3500),
    'game.lift(' + '('.repeat(600) + '1' + ')'.repeat(600) + ');',
    'if (on)'.repeat(600) + ' {}',
  ];
  const t = performance.now();
  for (const code of deep) expect(() => compile(body(code))).toThrow(/^Line \d+ · /);
  expect(performance.now() - t).toBeLessThan(15000);
  // The parser starts afresh after each of them.
  expect(tick(bound(compile(body('game.lift(' + '('.repeat(400) + '1' + ')'.repeat(400) + ');'))), frame()).lift).toBe(1);
  expect(() => compile(body('\n'.repeat(600)))).toThrow(/500 lines/);
});
it('stops a loop by itself and many busy behaviors together', () => {
  const loop = compile(body('while (true) {}'));
  expect(() => tick(bound(loop), frame())).toThrow(/Line 3 · Too many steps/);
  expect(() => tick(bound(compile(body('let s = "aaaaaaaa"; while (true) { s = s + s; }'))), frame())).toThrow(/too long/);
  // Each stays just under its own limit.
  const busy = compile(body('let i = 0; while (i < 200) { i = i + 1; }'));
  const scene = { left: SCENE_STEPS };
  let ran = 0;
  expect(() => {
    for (; ran < 128; ran++) tick(bound(busy), frame(), scene);
  }).toThrow(/this scene.*together/);
  expect(ran).toBeGreaterThanOrEqual(Math.floor(SCENE_STEPS / STEPS));
  expect(ran).toBeLessThan(40);
  // 128 gates are far from it.
  const all = { left: SCENE_STEPS },
    plain = compile(gateSource);
  for (let i = 0; i < 128; i++) tick(bound(plain), { ...frame(), keys: new Set(['brass']) }, all);
  expect(all.left).toBeGreaterThan(SCENE_STEPS / 2);
});

it('takes nothing from a scene file that only a component scene may hand to Play', async () => {
  const p = await project();
  const node = {
    ...box('b'),
    behavior: {
      ref: 'x', revision: 'x', name: 'Hidden', values: {}, source: 'SECRET SOURCE',
      program: { defaults: {}, code: [{ line: 1, op: 'say', arg: 'hello' }] },
    },
    person: { format: 'broken' }, pickup: { key: 'k', radius: 9 }, barrier: [1, 1, 1], seat: true, visualOf: 'b',
  };
  await p.commit('Import', async (d) =>
    d.set({ entry: projectRef('scene', await d.add('scene', 'Yard', { version: 1, nodes: [node] })) }),
  );
  const game = await prepareGame(p.contents());
  expect(game.hasBehaviors || game.hasMotion).toBe(false);
  const [out] = JSON.parse(game.json).layout.nodes;
  for (const key of ['behavior', 'person', 'pickup', 'barrier', 'seat', 'visualOf']) expect(out).not.toHaveProperty(key);
  expect(game.json).not.toContain('SECRET');
});
it('writes names as text into a published game, its source only when asked, and what it runs', async () => {
  const p = await project();
  const evil = '</script><img src=x onerror=alert(1)>';
  const { script } = await gate(p);
  await p.commit('Rename', (d) => {
    d.rename(script, evil);
    d.set({ name: evil });
  });
  const game = await prepareGame(p.contents());
  const site = await buildSite(p.manifest, game.json, presets[2], { script: '/* player */', icons: {} });
  const page = await site.blob.text();
  expect(page).not.toContain('<img');
  expect(page.match(/<\/script/g)).toHaveLength(2);
  expect(page).not.toContain('export function update');
  expect(JSON.parse(game.json).behaviors).toBe(true);
});
it('refuses a prototype in the settings of a behavior', async () => {
  const p = await project();
  const made = await gate(p);
  const doc = await p.read<{ entities: Record<string, { components: { behavior: { numbers: unknown } } }> }>(made.gate);
  doc.entities[made.root].components.behavior.numbers = JSON.parse('{"__proto__": 5}');
  await expect(p.commit('Edit', (d) => d.write(made.gate, doc))).rejects.toThrow(/__proto__/);
});

it('asks about each version of each behavior in each project, once', async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  const asked: string[] = [];
  vi.doMock('../examples/studio/project/sheet', () => ({
    choose: async (_: string, text: string) => {
      asked.push(text);
      return true;
    },
  }));
  try {
    const { permit } = await import('../examples/studio/behavior/permission');
    const b = { name: 'Gate', ref: 'ref:behavior:a', revision: '1'.repeat(64) };
    expect(await permit('p-1', [{ behavior: b }, {}, { behavior: b }])).toBe(true);
    await permit('p-1', [{ behavior: b }]);
    expect(asked).toHaveLength(1);
    await permit('p-1', [{ behavior: { ...b, revision: '2'.repeat(64) } }]);
    await permit('p-1', [{ behavior: { ...b, ref: 'ref:behavior:b' } }]);
    await permit('p-2', [{ behavior: b }]);
    expect(asked).toHaveLength(4);
    await permit('p-3', [{ behavior: { ...b, name: 'Safe\n\u202eedoc' } }]);
    expect(asked[4]).toContain('“Safe edoc”');
  } finally {
    vi.doUnmock('../examples/studio/project/sheet');
    vi.unstubAllGlobals();
  }
});

it('asks which code stays when two edits that work alone do not work together', async () => {
  const p = await project();
  const { script } = await gate(p);
  const [base, ours, theirs] = await copies(p, 3);
  const write = (q: GameProject, source: string) =>
    q.commit('Edit', (d) => d.write(script, { format: 'fresnel-behavior-v1', source }));
  await write(ours, gateSource.replace('  if (', '  let n = 1;\n  if ('));
  await write(theirs, gateSource.replace('    game.lift(0);\n', '    game.lift(0);\n    let n = 2;\n'));
  const [b, l, r] = await Promise.all([base, ours, theirs].map((q) => snapshot(q.contents())));
  expect(compare(b, l).map((c) => [c.message, c.before, c.after])).toEqual([['Key gate · Line 9 added', undefined, '  let n = 1;']]);
  const review = await merge(b, l, r);
  expect(review.questions).toHaveLength(1);
  expect(review.questions[0].message).toMatch(/Key gate do not fit together: Line \d+.*Which should stay whole/);
  const done = await merge(b, l, r, { ['/documents/' + script]: 'theirs' });
  expect(done.issues).toEqual([]);
  expect(done.result.texts[script]).toContain('let n = 2');
  expect(done.result.texts[script]).not.toContain('let n = 1');
});
it('keeps one setup when two people were both first to set up a model, and opens a project that has two', async () => {
  const p = await project();
  let id = '';
  await p.commit('Model', async (d) => void (id = await d.addAsset('model', 'Bench', bench(), 'glb')));
  const ref = projectRef('model', id);
  const [base, ours, theirs, same] = await copies(p, 4);
  const add = (q: GameProject, damage?: string) =>
    q.commit('Setup', async (d) => {
      let s = firstImport(bench(), ref, 'bench.glb');
      if (damage) s = setPart(s, partOf(s, 'Middle'), { damage });
      await d.add('model-setup', 'Bench setup', s);
    });
  await add(ours, 'Boards');
  await add(theirs, 'Slats');
  await add(same, 'Boards');
  const [b, l, r, e] = await Promise.all([base, ours, theirs, same].map((q) => snapshot(q.contents())));
  const equal = await merge(b, l, e);
  expect([equal.questions, equal.issues, equal.left, equal.changes]).toEqual([[], [], [], []]);
  const review = await merge(b, l, r);
  expect(review.questions.map((q) => q.message)).toEqual([
    'Both versions set up the model bench.glb. Which setup should stay?',
  ]);
  for (const [side, group] of [['ours', 'Boards'], ['theirs', 'Slats']] as const) {
    const { result, issues, left } = await merge(b, l, r, { [review.questions[0].path]: side });
    expect([issues, left]).toEqual([[], []]);
    const texts = Object.entries(result.manifest.documents).filter(([, d]) => d.kind === 'model-setup').map(([k]) => result.texts[k]);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain(group);
  }
  await add(ours, 'Slats');
  const problems: string[] = [];
  expect((await setups(ours.contents(), (text) => problems.push(text))).size).toBe(1);
  expect(problems.join()).toMatch(/Two setups/);
  await expect(setups(ours.contents())).rejects.toThrow(/Two setups/);
});
it('merges any two sets of line edits into what each side wrote', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 400; run++) {
    const base = Array.from({ length: random(9) }, (_, i) => 'l' + (i % 3));
    const change = () => {
      const out = [...base];
      for (let k = random(4); k; k--) out.splice(random(out.length + 1), random(3), ...Array.from({ length: random(3) }, () => 'n' + random(5)));
      return out;
    };
    const [l, r] = [change(), change()];
    // Applying the edits gives the other text.
    const again = [...base];
    for (const e of edits(base, l).reverse()) again.splice(e.at, e.end - e.at, ...e.lines);
    expect(again).toEqual(l);
    const text = (v: string[]) => v.join('\n');
    const never = () => {
      throw Error('No question here');
    };
    expect(mergeLines(text(base), text(l), text(base), never)).toBe(text(l));
    expect(mergeLines(text(base), text(base), text(r), never)).toBe(text(r));
    expect(mergeLines(text(base), text(l), text(l), never)).toBe(text(l));
  }
});

it('takes each walkthrough back in one step, and publishes the same bytes from an export', async () => {
  const p = await project();
  const files = () => Promise.all(Object.keys(p.manifest.documents).sort().map(async (id) => [id, JSON.stringify(await p.read(id))]));
  const start = await files();
  const entry = p.manifest.entry;
  for (const make of [
    () => gate(p),
    () => new EntityEditor(p, studioTypes).edit('Park', async (edit) => void (await park(edit, bench()))),
    () => addPass(p),
  ]) {
    await make();
    const after = await files();
    expect(after.length).toBeGreaterThan(start.length);
    const [copy] = await copies(p, 1);
    expect((await prepareGame(copy.contents())).json).toBe((await prepareGame(p.contents())).json);
    await p.undo();
    expect([await files(), Object.keys(p.manifest.assets), p.manifest.entry]).toEqual([start, [], entry]);
    await p.redo();
    expect(await files()).toEqual(after);
    await p.undo();
  }
});

it('starts afresh from any damaged save and leaves the player alone', async () => {
  const p = await project();
  await addPass(p);
  const data = JSON.parse((await prepareGame(p.contents())).json).mission as MissionGame;
  const start = () => ({ x: 0, y: 0, z: -13, yaw: 0, pitch: 0, vy: 0 });
  const j = new Journey(data, start());
  j.session.choose(0);
  Object.assign(j.pawn, { x: 0, z: -19 });
  j.session.tick(1 / 60);
  expect(j.advance()).toBe(true);
  const good = j.checkpoint();
  expect(new Journey(data, start()).restore(good)).toBe(true);
  const paths: (string | number)[][] = [];
  const walk = (v: unknown, at: (string | number)[]) => {
    if (at.length) paths.push(at);
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...at, k]);
  };
  const parse = () => {
    const c = JSON.parse(good);
    return typeof c.step === 'string' ? { ...c, step: JSON.parse(c.step) } : c;
  };
  walk(parse(), []);
  let refused = 0;
  for (const path of paths)
    for (const value of [null, -1, 1e300, 'x', {}, [], [null], undefined]) {
      const c = parse();
      let o = c;
      for (const k of path.slice(0, -1)) o = o[k];
      o[path.at(-1)!] = value;
      if (c.step && typeof c.step === 'object') c.step = JSON.stringify(c.step);
      const k = new Journey(data, start());
      if (!k.restore(JSON.stringify(c))) {
        refused++;
        expect(k.pawn).toEqual(start());
        expect(k.index).toBe(0);
      } else {
        expect(Object.values(k.pawn).every((v) => typeof v !== 'number' || Number.isFinite(v))).toBe(true);
        expect(k.session.mode).toBe('play');
      }
    }
  expect(refused).toBeGreaterThan(50);
  for (const text of ['', 'null', '[]', '{"__proto__":{"version":2}}', good.slice(0, -9), 'x'.repeat(300000)])
    expect(new Journey(data, start()).restore(text)).toBe(false);
  expect(({} as { version?: number }).version).toBeUndefined();
});

it('says that a BVH file is damaged, whatever is wrong with it', () => {
  const whole =
    'HIERARCHY\nROOT Hips\n{\nOFFSET 0 90 0\nCHANNELS 3 Xposition Yposition Zposition\nEnd Site\n{\nOFFSET 0 5 0\n}\n}\nMOTION\nFrames: 2\nFrame Time: 0.033\n0 0 0\n0 1 0\n';
  expect(readBvh(whole).skeleton.bones[0].name).toBe('Hips');
  for (const text of ['', 'hello\nworld', whole.slice(0, 60), whole.replace('Frames: 2', 'Frames: 1000000000')])
    expect(() => readBvh(text)).toThrow(/damaged or incomplete/);
});

it('refuses graphs with names of the language, and keeps a character out of what blocks it', () => {
  for (const name of ['__proto__', 'constructor', 'toString']) {
    const g = walkingGraph();
    g.layers[0].states = JSON.parse(JSON.stringify(g.layers[0].states).replace('"Rest":', JSON.stringify(name) + ':'));
    expect(() => checkMotion(g)).toThrow();
    const h = walkingGraph();
    h.params = JSON.parse('{"speed":0,"seated":false,' + JSON.stringify(name) + ':1}');
    expect(() => checkMotion(h)).toThrow();
  }
  // A closed gate at z = 1.
  const actor = walker(walkingGraph(), { x: 0, y: 0, z: 0, yaw: 0 }, [], ({ x, z }) => ({ x, z: Math.min(1, z) }));
  const zs: number[] = [];
  for (let i = 0; i < 240; i++) {
    actor.step(1 / 60, new Set(['KeyW', 'ShiftLeft']));
    zs.push(actor.body.z);
  }
  expect(Math.max(...zs)).toBeLessThan(1.05);
  // It stands there without shaking.
  expect(Math.max(...zs.slice(120)) - Math.min(...zs.slice(120))).toBeLessThan(0.002);
  for (let i = 0; i < 60; i++) actor.step(1 / 60, new Set(['KeyS']));
  expect(actor.body.z).toBeLessThan(0.3);
  expect(seatHeight).toBeGreaterThan(0);
  actor.dispose();
});
