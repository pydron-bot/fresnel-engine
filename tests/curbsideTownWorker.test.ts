/** A town worked out beside the page (`examples/curbside-city/town/`): the same bytes in a worker as on the page, everywhere. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Worker as Thread } from 'node:worker_threads';
import { build } from 'esbuild';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planCauseways } from '../examples/curbside-city/causewayPlan';
import { coastInputOf, usesStormSea } from '../examples/curbside-city/curbsideSea';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeMapField } from '../examples/curbside-city/island/mapField';
import { planPaving } from '../examples/curbside-city/island/paving';
import { bakeTerrain } from '../examples/curbside-city/island/terrain';
import { PLACE_IDS, placeFor } from '../examples/curbside-city/places/index';
import { landInput, seaInput, TOWN_JOBS, type Land, type SeaInput } from '../examples/curbside-city/town/plain';
import { withLinks } from '../examples/curbside-city/travel/links';
import { allAtOnce } from '../src/core/steps';
import { toHalfFloat } from '../src/core/halfFloat';
import { BesideWork } from '../src/experimental/besideWork';
import { gridHeight } from '../src/world/liftGrid';
import type { CityMapFile } from '../src/world/cityMap';

/** The browser's `Worker` over a thread of node's, running the very file the page would start. */
class WebWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  private readonly thread: Thread;
  constructor(code: string) {
    this.thread = new Thread(`const { parentPort } = require('node:worker_threads'); globalThis.postMessage = (m, t) => parentPort.postMessage(m, t); parentPort.on('message', (data) => globalThis.onmessage({ data }));\n${code}`, { eval: true });
    this.thread.on('message', (data) => this.onmessage?.({ data } as MessageEvent));
    this.thread.on('error', (e) => this.onerror?.({ message: (e as Error).message } as ErrorEvent));
  }
  postMessage(m: unknown, t: never[] = []): void { this.thread.postMessage(m, t); }
  terminate(): void { void this.thread.terminate(); }
}
/** What a result is, with its arrays as their kind, length and a digest of their bytes: a million numbers one by one take a minute. */
const digest = (v: unknown): unknown =>
  ArrayBuffer.isView(v) ? [v.constructor.name, v.byteLength, createHash('sha256').update(Buffer.from(v.buffer, v.byteOffset, v.byteLength)).digest('hex')]
    : Array.isArray(v) ? v.map(digest) : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, digest(x)])) : v;
let code = '', inputs: string[] = [], work: BesideWork<typeof TOWN_JOBS>;
beforeAll(async () => {
  const r = await build({ entryPoints: ['examples/curbside-city/town/worker.ts'], bundle: true, write: false, metafile: true, minify: true, format: 'cjs' });
  code = r.outputFiles[0].text;
  inputs = Object.keys(r.metafile.inputs);
  work = new BesideWork(() => new WebWorker(code) as unknown as Worker);
});
afterAll(() => work.dispose());

it('the worker brings no three.js and is small', () => {
  expect(inputs.filter((f) => f.includes('node_modules'))).toEqual([]);
  expect(code.length).toBeLessThan(40_000);
});

const map = (id: string): CityMapFile => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
describe.each(PLACE_IDS)('%s', (id) => {
  const asMade = map(id), linked = withLinks(asMade), wanted = landInput(linked, asMade);
  let land: Land, sea: SeaInput | null;

  it('has the same ground and hills from the worker as from the page, and as before there was one', async () => {
    const beside = await work.ask('land', wanted);
    land = allAtOnce(TOWN_JOBS.land(wanted));
    expect(beside).not.toBeNull();
    // Kinds of arrays, their lengths and every number in them.
    expect(digest(beside)).toStrictEqual(digest(land));
    const graph = graphFromMap(linked), field = bakeMapField(linked, graph);
    expect(digest(land.field)).toStrictEqual(digest(field));
    expect(digest(land.hills)).toStrictEqual(digest(bakeTerrain(linked, graph, field)));
    expect(!!land.paving).toBe(id === 'palmera');
    if (land.paving) expect(digest(land.paving)).toStrictEqual(digest(planPaving(linked, field)));
    if (linked !== asMade) expect(digest(land.madeField)).toStrictEqual(digest(bakeMapField(asMade, graphFromMap(asMade))));
    else expect(land.madeField).toBeNull();
  }, 60_000);

  it('and the same coast, in every cell what the sea was told before', async () => {
    const { hills } = land, over = (x: number, z: number): number => (hills ? gridHeight(hills, hills.heights, x, z) - gridHeight(hills, hills.ground, x, z) : 0);
    const { feet } = planCauseways(graphFromMap(linked), land.field, placeFor(id).ground.ownCauseways ? over : null);
    for (const tier of ['phone', 'high'] as const) {
      const o = coastInputOf(id, linked, tier, land.field, hills, feet);
      sea = o && seaInput({ ...o, map: linked });
      if (!sea) return void expect(usesStormSea(id, linked)).toBe(false);
      const beside = await work.ask('sea', sea), here = allAtOnce(TOWN_JOBS.sea(sea));
      expect(digest(beside)).toStrictEqual(digest(here));
      expect(here.resolution).toBe(tier === 'phone' ? 256 : 384);
      expect(here.cells.some((d) => d < 0) && here.cells.some((d) => d > 5)).toBe(true);
    }
  }, 60_000);
});

it('a half float is three.js’ own, bit for bit', () => {
  const bits = new Uint32Array(1), float = new Float32Array(bits.buffer);
  // Every exponent, both signs, and mantissas at and beside every step.
  for (let e = 0; e < 512; e++) for (const m of [0, 1, 0x1fff, 0x2000, 0x2001, 0x3fffff, 0x400000, 0x7fe000, 0x7fffff]) {
    bits[0] = e * 2 ** 23 + m;
    if (Number.isNaN(float[0]) || Math.abs(float[0]) > 65504) continue;
    expect(toHalfFloat(float[0]), String(float[0])).toBe(THREE.DataUtils.toHalfFloat(float[0]));
  }
  expect([toHalfFloat(1e9), toHalfFloat(-1e9)]).toEqual([toHalfFloat(65504), toHalfFloat(-65504)]);
});
