/** Storm Rescue (external/storm-rescue), without a renderer: its story, its chart and a pilot who sails both endings. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { StormSea } from 'fresnel-engine/webgpu';
import { Handling, type Helm } from '../external/storm-rescue/src/handling';
import * as L from '../external/storm-rescue/src/layout';
import { PEOPLE } from '../external/storm-rescue/src/people';
import { Pilot } from '../external/storm-rescue/src/pilot';
import { LINES, type Ending } from '../external/storm-rescue/src/script';
import { Story, type Checkpoint, type Stage, type StoryEvent } from '../external/storm-rescue/src/story';
import { WIND_ANGLE } from '../external/storm-rescue/src/wind';

const STEP = 1 / 60;

/** The whole night at the wheel: the same story, sea, hull and rocks as the game, with nobody watching. */
function sail(route: Ending, from?: Checkpoint) {
  const events: StoryEvent[] = [];
  const stages: { stage: Stage; at: number }[] = [];
  const story = new Story((e) => {
    events.push(e);
    if (e.type === 'stage') stages.push({ stage: e.stage, at: story?.elapsed ?? 0 });
  });
  const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.depthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE, coastResolution: 160 });
  const boat = new Handling(sea);
  const pilot = new Pilot();
  let hits = 0, worst = 1, state = 0.16, nobody = 0;
  const heard = { slam: () => {}, hit: () => void hits++ };
  boat.place(from ? L.DROP_OFF : L.START, 0.1);
  if (from) story.resume(from);
  else story.begin();
  let t = 0;
  for (; t < 1500 && story.stage !== 'end'; t += STEP) {
    state += (story.mood.sea - state) * (1 - Math.exp(-STEP * 0.055));
    sea.state = state;
    sea.time = t;
    const p = boat.hull.position;
    const at = { x: p.x, z: p.z, yaw: boat.hull.yaw, speed: boat.hull.speed };
    let helm: Helm = { throttle: 0, steer: 0, boost: false };
    if (story.stage === 'choice') {
      if (events[events.length - 1]?.type === 'choice') story.choose(route);
    } else helm = pilot.steer(STEP, at, story.target(p) ?? story.holds[0] ?? null, story.rogueIn !== null);
    boat.step(STEP, helm, state, heard, story.stage !== 'edda' && story.stage !== 'return' && story.stage !== 'adrift');
    story.update(STEP, at);
    // The beam goes round every eleven seconds.
    if (story.lampOn && Math.floor(t / 11) !== Math.floor((t - STEP) / 11)) story.reveal(() => true);
    worst = Math.min(worst, boat.hull.health);
    // What the ring on the screen names has to be there: "Taking Liv aboard".
    if (story.active?.kind === 'pickup' && !story.active.people.length) nobody++;
  }
  sea.dispose();
  return { story, events, stages, hits, worst, nobody, seconds: t };
}

describe('Storm Rescue chart', () => {
  it('leaves room for the boat wherever she has to go', () => {
    const hit = { nx: 0, nz: 0, depth: 0 };
    const places = { START: L.START, DROP_OFF: L.DROP_OFF, IDA: L.IDA_START, TEETH: L.TEETH_LANDING, LIGHT: L.LIGHT_LANDING, TRAWLER: L.TRAWLER_SIDE };
    for (const [name, p] of Object.entries(places)) {
      expect(L.depthAt(p.x, p.z), `${name} depth`).toBeGreaterThan(1.6);
      expect(L.contactAt(p.x, p.z, 1.6, true, hit), `${name} clear`).toBe(false);
    }
  });

  it('keeps the houses, the station and the lighthouse on dry land', () => {
    for (const c of [...L.COTTAGES, L.LIGHTHOUSE]) expect(L.heightAt(c.x, c.z)).toBeGreaterThan(1.8);
    expect(L.shelterAt(0, 180)).toBeLessThan(0.2);
    expect(L.shelterAt(0, 420)).toBeGreaterThan(0.9);
  });
});

describe('Storm Rescue story', () => {
  it.each<[Ending, Stage[]]>([
    ['light', ['ida', 'teeth', 'home', 'choice', 'light', 'adrift', 'return', 'end']],
    ['lanterns', ['ida', 'teeth', 'home', 'choice', 'wreck', 'edda', 'return', 'end']],
  ])('can be sailed to the %s ending', (route, expected) => {
    const run = sail(route);
    expect(run.stages.map((s) => s.stage)).toEqual(expected);
    expect(run.events.at(-1)).toEqual({ type: 'end', ending: route });
    expect(run.nobody).toBe(0);
    // Everyone is accounted for, whoever pulled them out.
    expect([...run.story.saved, ...run.story.otherShip].sort()).toEqual(PEOPLE.map((p) => p.id).sort());
    expect(run.worst).toBeGreaterThan(0);
  }, 60_000);

  it('takes up a checkpoint where it was left, and sends the other call from the same quay', () => {
    const first = sail('light');
    const choice = first.events.find((e) => e.type === 'checkpoint' && e.data.stage === 'choice');
    expect(choice).toBeDefined();
    const again = sail('lanterns', (choice as { data: Checkpoint }).data);
    expect(again.events.at(-1)).toEqual({ type: 'end', ending: 'lanterns' });
    expect(again.story.saved.length + again.story.otherShip.length).toBe(PEOPLE.length);
  }, 60_000);

  it('has the Nordlys bring in anyone who is left too long', () => {
    const story = new Story(() => {});
    story.resume({ stage: 'adrift', saved: ['ida', 'jonas', 'liv', 'nils', 'edda'], aboard: [], otherShip: [], elapsed: 200, route: 'light' });
    for (let t = 0; t < 230; t += STEP) story.update(STEP, { x: -300, z: 300, speed: 5, yaw: 0 });
    expect(story.otherShip.sort()).toEqual(['emeka', 'pia', 'tor']);
    expect(story.stage).toBe('return');
  });

  it('goes on to the next line when one is skipped, and says no more than it has', () => {
    const said: string[] = [];
    const story = new Story((e) => e.type === 'line' && said.push(e.line.text));
    story.begin();
    const at = { x: L.START.x, z: L.START.z, yaw: 0, speed: 0 };
    for (let i = 0; i < 40; i++) {
      story.update(STEP, at);
      story.skip();
    }
    expect(said.length).toBeGreaterThan(1);
    expect(new Set(said).size).toBe(said.length);
  });

  it('leaves nothing on its way when the player goes back to the title', () => {
    const story = new Story(() => {});
    story.begin();
    story.rogueIn = 3;
    story.rest();
    expect([story.stage, story.rogueIn, story.active, story.holds.length, story.aboard.length]).toEqual(['title', null, null, 0, 0]);
    const events: StoryEvent[] = [];
    const quiet = new Story((e) => events.push(e));
    quiet.rest();
    for (let i = 0; i < 600; i++) quiet.update(STEP, { x: 0, z: 0, yaw: 0, speed: 0 });
    expect(events).toEqual([]);
  });

  it('gives every speaker something to say in plain lines', () => {
    for (const lines of Object.values(LINES)) for (const l of lines) expect(l.text.length).toBeLessThan(150);
  });

  it('preserves exact heightAt, rockAt, and seaDepthAt values with bounding guards', () => {
    const sm = (a: number, b: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const lr = (a: number, b: number, t: number) => a + (b - a) * t;
    const h = (x: number, z: number) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
    const n = (x: number, z: number) => {
      const ix = Math.floor(x), iz = Math.floor(z);
      const fx = sm(0, 1, x - ix), fz = sm(0, 1, z - iz);
      return lr(lr(h(ix, iz), h(ix + 1, iz), fx), lr(h(ix, iz + 1), h(ix + 1, iz + 1), fx), fz) * 2 - 1;
    };
    const f = (x: number, z: number) => n(x, z) * 0.55 + n(x * 2.1 + 9, z * 2.1) * 0.28 + n(x * 4.3, z * 4.3 + 5) * 0.17;
    const ins = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) =>
      (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz);
    const seg = (x: number, z: number, a: L.Spot, b: L.Spot) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    };
    const refHeight = (x: number, z: number) => {
      let best = -26;
      const wobble = f(x / 74, z / 74);
      let d = ins(x, z, -8, -14, 262, 176) + wobble * 40 + f(x / 29 + 3, z / 29) * 9;
      const bay = Math.min(150 - z, 88 - Math.abs(x)) * -1;
      if (z > 90 && z < 240 && Math.abs(x) < 130) d = Math.min(d, z > 146 ? -(z - 146) * 1.1 : lr(d, Math.max(8, 150 - z), sm(90, 128, z) * sm(20, -14, bay - 20)));
      if (d > -90) {
        const south = sm(-10, 120, z);
        const cliff = sm(0, lr(20, 54, south), d) * lr(17, 5.4, south) + sm(0, 6, d) * 1.7;
        const hill = 46 * sm(1, 0, Math.hypot((x + 78) / 172, (z + 52) / 104)) + 22 * sm(1, 0, Math.hypot((x - 104) / 128, (z + 46) / 84));
        const rough = f(x / 31 + 4, z / 31) * 3.4 * sm(14, 60, d);
        let hv = d < 0 ? d * 0.42 : cliff + (hill + rough) * sm(4, 70, d);
        const level = sm(120, 88, Math.abs(x)) * sm(74, 122, z) * sm(0, 5, d);
        hv = lr(hv, 2.5 + sm(136, 92, z) * 3.2, level * 0.92);
        best = Math.max(best, hv);
      }
      if (z > 118 && z < 146.4 && Math.abs(x) < 90) best = Math.max(best, lr(best, L.QUAY.y - 0.05, sm(118, 128, z)));
      if (z > 146 && z < 262 && Math.abs(x) < 96) best = Math.min(best, Math.max(-6.5, -(z - 146) * 0.8));
      for (const isle of L.ISLES) {
        const e = ins(x, z, isle.x, isle.z, isle.rx, isle.rz) + (f(x / 33 + isle.x, z / 33) * 0.95 + f(x / 13, z / 13 + isle.x) * 0.3) * isle.bank;
        if (e < -60) continue;
        const hv = e < 0 ? e * 0.55 : sm(0, isle.bank, e) * isle.height * (0.9 + f(x / 13, z / 13 + isle.z) * 0.22);
        best = Math.max(best, hv);
      }
      const landing = Math.hypot(x - L.TEETH_LANDING.x, (z - L.TEETH_LANDING.z) * 0.7);
      if (landing < 12) best = Math.min(best, lr(-4.5, 4, sm(5.5, 11, landing)));
      for (const arm of L.BREAKWATERS) for (let i = 0; i < arm.length - 1; i++) {
        const s = seg(x, z, arm[i], arm[i + 1]);
        if (s < 22) best = Math.max(best, lr(2.7, -7, sm(3.4, 15, s)));
      }
      return best;
    };
    const refRock = (x: number, z: number) => {
      let r = 0;
      for (const arm of L.BREAKWATERS) for (let i = 0; i < arm.length - 1; i++) r = Math.max(r, sm(17, 13, seg(x, z, arm[i], arm[i + 1])));
      for (const isle of L.ISLES) {
        const e = ins(x, z, isle.x, isle.z, isle.rx, isle.rz);
        if (e > -20) r = Math.max(r, sm(isle.bank * (isle.height < 5 ? 1.7 : 0.8), isle.bank * 0.2, e + f(x / 9, z / 9) * 9));
      }
      return r;
    };
    const refSeaDepth = (x: number, z: number) => {
      let d = -refHeight(x, z);
      for (const s of L.STACKS) {
        const edge = Math.hypot(x - s.x, z - s.z) - s.r * 0.85;
        if (edge < 8) d = Math.min(d, Math.max(-2.2, edge * 0.42));
      }
      return d;
    };
    // Dense grid across the whole map plus targeted spots on every island, landing, quay, breakwater, and stack.
    let checks = 0;
    for (let z = -700; z <= 700; z += 35) for (let x = -700; x <= 700; x += 35) {
      expect(L.heightAt(x, z)).toBe(refHeight(x, z));
      expect(L.rockAt(x, z)).toBe(refRock(x, z));
      expect(L.seaDepthAt(x, z)).toBe(refSeaDepth(x, z));
      checks++;
    }
    for (const s of L.STACKS) {
      expect(L.seaDepthAt(s.x, s.z)).toBe(refSeaDepth(s.x, s.z));
      expect(L.seaDepthAt(s.x + s.r + 7.9, s.z)).toBe(refSeaDepth(s.x + s.r + 7.9, s.z));
    }
    expect(checks).toBe(41 * 41);
  });
});

describe('white water at the rocks', () => {
  it('stands round the breakwaters and the stacks, not on the open sea, on dry land or in the harbour', () => {
    // Out from a rock, along 24 lines: the most white water on the way.
    const most = (x: number, z: number, far: number): number => {
      let m = 0;
      for (let a = 0; a < 24; a++) for (let d = 0; d < far; d += 0.5) m = Math.max(m, L.surfAt(x + Math.cos(a * Math.PI / 12) * d, z + Math.sin(a * Math.PI / 12) * d));
      return m;
    };
    for (const s of L.STACKS) expect(most(s.x, s.z, s.r + 9), `stack at ${s.x}, ${s.z}`).toBeGreaterThan(0.3);
    expect(most(-72, 246, 25)).toBeGreaterThan(0.3);
    expect(most(60, 420, 20)).toBe(0);
    expect(most(0, 200, 20)).toBeLessThan(0.1);
    for (let x = -600; x <= 600; x += 7) for (let z = -600; z <= 600; z += 7) {
      const v = L.surfAt(x, z), depth = L.seaDepthAt(x, z);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (depth > 4.5 || depth < -1.5) expect(v).toBe(0);
    }
  });
});

describe('the engine Storm Rescue is built on', () => {
  // Its build and its check run outside this repository, on the packed engine; that takes minutes, this doesn't.
  it('is only what the package exports, by names its documents know', async () => {
    const root = fileURLToPath(new URL('..', import.meta.url)), game = join(root, 'external/storm-rescue'), read = (f: string): string => readFileSync(f, 'utf8');
    const files = (dir: string, end: RegExp): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && end.test(f.name)).map((f) => join(f.parentPath, f.name));
    const words = new Set([...files(join(root, 'docs'), /\.md$/).filter((f) => !f.includes('archive')), join(root, 'README.md'), join(root, 'CHANGELOG.md')].flatMap((f) => read(f).match(/[A-Za-z_]\w+/g) ?? []));
    const { exports } = JSON.parse(read(join(root, 'package.json'))) as { exports: Record<string, unknown> };
    const wrong: string[] = [];
    let names = 0;
    for (const file of files(join(game, 'src'), /\.ts$/)) for (const [, clause = '', from] of read(file).matchAll(/^(?:import|export)\s+(?:([^'";]*?)\s+from\s+)?['"]([^'"]+)['"]/gm)) {
      if (from.startsWith('.') && relative(game, resolve(file, '..', from)).startsWith('..')) wrong.push(`${file} reaches outside the game: ${from}`);
      if (!from.startsWith('fresnel-engine')) continue;
      if (!(`.${from.slice('fresnel-engine'.length)}` in exports)) wrong.push(`${from} is not exported`);
      for (const part of clause.replace(/^type\s+/, '').replace(/[{}]/g, '').split(',')) {
        const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0];
        if (!name) continue;
        names++;
        if (!words.has(name)) wrong.push(`${name} is in no document`);
      }
    }
    expect(wrong).toEqual([]);
    expect(names).toBeGreaterThan(20);
  });
});
