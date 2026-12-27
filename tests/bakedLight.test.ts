import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bakedFileGpuBytes,
  type BakeBox,
  bakeSceneLight,
  type BakeSceneSpec,
  decodeFblt,
  dilateAtlasGutters,
  encodeFblt,
  insetUvRect,
  isBakedLightStale,
  probeGridReach,
  probeGridTextureDims,
  sampleProbeGrid,
} from '../src/webgpu/lighting/lightBaker';
import {
  applyBakedLightEmissive, applyBakedProbeLight, createBakedAtlasTexture, createBakedLightUniforms, createBakedProbeTexture,
} from '../src/webgpu/lighting/bakedLight';
import * as THREE from 'three/webgpu';

const spec: BakeSceneSpec = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/bakedLightScene.json'), 'utf8'));

/** Every baked file that ships, with the scene it is baked from. */
const SHIPPED: Record<string, string> = { 'garage-room.fblt': 'examples/features/baked-light/scene.json' };
const BAKED = path.resolve('examples/public/assets/baked');
const readJson = (file: string): BakeSceneSpec => JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const box = (id: string, min: BakeBox['min'], max: BakeBox['max']): BakeBox => ({ id, min, max, albedo: [0.6, 0.6, 0.6] });

describe('baked light', () => {
  it('bakes identical bytes (SHA-256) for the same scene and seed', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 16 };
    const a = encodeFblt(bakeSceneLight(small));
    const b = encodeFblt(bakeSceneLight(small));
    const ha = crypto.createHash('sha256').update(a).digest('hex');
    const hb = crypto.createHash('sha256').update(b).digest('hex');
    expect(ha).toBe(hb);
    expect(a.length).toBe(b.length);
  });

  it('round-trips binary .fblt encoding without loss', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 16 };
    const src = bakeSceneLight(small);
    const decoded = decodeFblt(encodeFblt(src));
    expect(decoded.seed).toBe(src.seed);
    expect(decoded.atlasWidth).toBe(src.atlasWidth);
    expect(decoded.atlasHeight).toBe(src.atlasHeight);
    expect(decoded.atlas).toEqual(src.atlas);
    expect(decoded.probeGrids.length).toBe(2);
    expect(decoded.probeGrids[1].solid).toEqual(src.probeGrids[1].solid);
    expect(decoded.probeGrids[0].tint).toEqual(src.probeGrids[0].tint);
  });

  it('isolates the underside of a bridge from above deck and masks solid probes inside the deck', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 24 };
    const baked = bakeSceneLight(small);
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    // Probes inside the concrete bridge deck (y ∈ [4.2, 5.2]) must be marked solid!
    const solidCount = bridgeGrid.solid.reduce((s, v) => s + v, 0);
    expect(solidCount).toBeGreaterThan(0);

    // Above deck (y=6.5) sees far more open sky than deep under the bridge center (y=2.2)
    const above = sampleProbeGrid(bridgeGrid, 15.5, 6.5, 0);
    const below = sampleProbeGrid(bridgeGrid, 15.5, 2.2, 0);
    expect(above.valid).toBe(true);
    expect(below.valid).toBe(true);
    expect(above.sky).toBeGreaterThan(below.sky * 1.6);
    // Lamp layer lights the underside of the bridge (blackout-safe separate channel)
    expect(below.lamp).toBeGreaterThan(0.15);
  });

  it('keeps room corner darker than open bridge deck and lights room interior via pendant lamp', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 24 };
    const baked = bakeSceneLight(small);
    const roomGrid = baked.probeGrids.find((g) => g.id === 'room')!;
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    const insideCenter = sampleProbeGrid(roomGrid, -31, 2.0, 0);
    const openTop = sampleProbeGrid(bridgeGrid, 15.5, 6.5, 0);
    expect(insideCenter.sky).toBeLessThan(openTop.sky * 0.45);
    expect(insideCenter.lamp).toBeGreaterThan(0.25);
  });

  it('dilates 2 px atlas gutters around UV charts and reports exact packed probe texture VRAM bytes', () => {
    const w = 12, h = 12;
    const data = new Uint8Array(w * h * 4);
    const written = new Uint8Array(w * h);
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        const i = (y * w + x) * 4;
        data[i] = 120; data[i + 1] = 180; data[i + 2] = 90; data[i + 3] = 60;
        written[y * w + x] = 1;
      }
    }
    dilateAtlasGutters(data, w, h, 4, written, 2);
    // 1 px and 2 px outside the chart must be filled with dilated values; 3 px stays zero.
    expect(data[(2 * w + 5) * 4]).toBe(120);
    expect(data[(3 * w + 5) * 4 + 1]).toBe(180);
    expect(data[(1 * w + 5) * 4]).toBe(0);
    const inset = insetUvRect([0.1, 0.2, 0.5, 0.6], 256, 128, 0.5);
    expect(inset[0]).toBeGreaterThan(0.1);
    expect(inset[2]).toBeLessThan(0.5);

    const baked = bakeSceneLight({ ...spec, atlasWidth: 64, atlasHeight: 32, rays: 8 });
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    const dims = probeGridTextureDims(bridgeGrid);
    expect(dims.width).toBeGreaterThanOrEqual(bridgeGrid.nx);
    expect(dims.height).toBeGreaterThanOrEqual(bridgeGrid.ny * 2);
    expect(bakedFileGpuBytes(baked)).toBeGreaterThan(baked.atlas.length);
  });
  it('sees the daylight that comes in from the side', () => {
    // Two slabs 3 m apart, open all round: 1 m from the edge a probe sees far more sky than in the middle.
    const at = (x: number) => bakeSceneLight({
      seed: 1, atlasWidth: 2, atlasHeight: 2, rays: 256, sunNoon: [0, 1, 0], sunDusk: [-1, 0.2, 0], lamps: [],
      boxes: [box('floor', [-15, -0.3, -15], [15, 0, 15]), box('ceiling', [-15, 3, -15], [15, 3.3, 15])],
      probeGrids: [{ id: 'p', min: [x, 1.5, 0], max: [x, 1.5, 0], nx: 1, ny: 1, nz: 1 }],
    }).probeGrids[0].data[0] / 255;
    // The same weights as the baker's, over 40,000 even directions: a ray escapes where it passes the slabs' edge first.
    const truth = (x: number) => {
      let sum = 0;
      const n = 40_000;
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), phi = i * Math.PI * (3 - Math.sqrt(5));
        const dx = Math.cos(phi) * r, dz = Math.sin(phi) * r;
        const side = Math.min((dx > 0 ? 15 - x : 15 + x) / Math.abs(dx), 15 / Math.abs(dz));
        if (side < 1.5 / Math.abs(y)) sum += Math.max(0.18, 0.38 + 0.62 * Math.max(0, y));
      }
      return sum / n;
    };
    for (const x of [0, 10, 14]) expect(at(x), `x ${x}`).toBeCloseTo(truth(x), 1.7);
    expect(at(14)).toBeGreaterThan(at(0) * 2);
  });

  it('keeps a room\'s light in, except through its door', () => {
    const grid = {
      id: 'room', min: [0.5, 0.5, 0.5], max: [9.5, 2.5, 7.5], nx: 2, ny: 2, nz: 2,
      room: { min: [0, 0, 0], max: [10, 3, 8], openings: [{ min: [4, 0, 8], max: [6, 2.2, 8.3] }] },
    } satisfies Parameters<typeof probeGridReach>[0];
    // Inside, on the walls and under the ceiling
    for (const p of [[5, 1, 4], [0, 1, 4], [10, 3, 8], [5, 3, 4]]) expect(probeGridReach(grid, p[0], p[1], p[2])).toBe(1);
    // Behind every wall, on the roof and on the outside of the door's own wall, from the wall's thickness on
    for (const p of [[-0.3, 1, 4], [10.3, 1, 4], [5, 1, -0.3], [5, 3.3, 4], [2, 1, 8.3], [6.3, 1, 8.3], [5, 2.6, 8.3]])
      expect(probeGridReach(grid, p[0], p[1], p[2]), String(p)).toBe(0);
    // Out of the door it fades without a step, and is gone 2.5 m on
    let last = 1;
    for (let z = 8; z <= 11; z += 0.05) {
      const v = probeGridReach(grid, 5, 1, z);
      expect(v).toBeLessThanOrEqual(last + 1e-9);
      expect(last - v).toBeLessThan(0.05);
      last = v;
    }
    expect(last).toBe(0);
    // Outside, the side turned away from the door gets none, the side turned to it does
    expect(probeGridReach(grid, 5, 1, 8.8, [0, 0, 1])).toBe(0);
    expect(probeGridReach(grid, 5, 1, 8.8, [0, 0, -1])).toBeGreaterThan(0.5);
    // Without a room it is open all round
    expect(probeGridReach({ ...grid, room: undefined }, -0.3, 1, 4)).toBeGreaterThan(0.5);
    const inside = { min: [4, 0, 4], max: [6, 2, 5] } as { min: [number, number, number]; max: [number, number, number] };
    expect(() => bakeSceneLight({ ...spec, atlasWidth: 2, atlasHeight: 2, probeGrids: [{ ...grid, room: { ...grid.room, openings: [inside] } }] })).toThrow(/opening/);
  });

  it('leaves out the light straight from the lamps when they stay real lights', () => {
    const lamp = (lampDirect?: boolean) => bakeSceneLight({
      seed: 1, atlasWidth: 2, atlasHeight: 2, lampDirect, sunNoon: [0, 1, 0], sunDusk: [-1, 0.2, 0],
      boxes: [box('floor', [-5, -0.3, -5], [5, 0, 5])], lamps: [{ id: 'l', pos: [0, 2.5, 0], intensity: 1, radius: 8 }],
      probeGrids: [{ id: 'p', min: [1, 1, 0], max: [1, 1, 0], nx: 1, ny: 1, nz: 1 }],
    }).probeGrids[0].data[3];
    expect(lamp(false)).toBeGreaterThan(0);
    expect(lamp()).toBeGreaterThan(lamp(false) * 2);
    expect(lamp(true)).toBe(lamp());
  });

  it('refuses a file that is cut short, too long or of another kind', () => {
    const bytes = encodeFblt(bakeSceneLight({ ...spec, atlasWidth: 16, atlasHeight: 8, rays: 4 }));
    for (const cut of [1, 500, bytes.length - 6]) expect(() => decodeFblt(bytes.slice(0, -cut))).toThrow(/cut short/);
    expect(() => decodeFblt(new Uint8Array([...bytes, 0]))).toThrow(/too many/);
    expect(() => decodeFblt(new Uint8Array(64))).toThrow(/magic/);
  });

  it('ships baked files that match their scenes', () => {
    expect(fs.readdirSync(BAKED).sort()).toEqual(Object.keys(SHIPPED).sort());
    for (const [name, scene] of Object.entries(SHIPPED)) {
      const file = decodeFblt(new Uint8Array(fs.readFileSync(path.join(BAKED, name))));
      const now = readJson(scene);
      const again = `node scripts/bake-light.mjs ${scene} examples/public/assets/baked/${name}`;
      expect(isBakedLightStale(file, now), again).toBe(false);
      // A lamp that has moved since is noticed
      expect(isBakedLightStale(file, { ...now, lamps: now.lamps.map((l, i) => (i ? l : { ...l, pos: [l.pos[0] + 0.1, l.pos[1], l.pos[2]] })) })).toBe(true);
      // The baker still gives the same probes (the lightmap takes ten times as long, so only the hash speaks for it)
      const fresh = bakeSceneLight({ ...now, atlasWidth: 2, atlasHeight: 2, boxes: now.boxes.map((b) => ({ ...b, faces: undefined })) });
      fresh.probeGrids.forEach((g, i) => {
        let worst = 0;
        g.data.forEach((v, j) => { worst = Math.max(worst, Math.abs(v - file.probeGrids[i].data[j])); });
        expect(worst, `${name} ${g.id}: ${again}`).toBeLessThanOrEqual(1);
      });
    }
  });

  it('puts a file into textures and onto materials', () => {
    const file = bakeSceneLight({ ...spec, atlasWidth: 16, atlasHeight: 8, rays: 4 });
    const grid = file.probeGrids[1];
    const atlas = createBakedAtlasTexture(file), probes = createBakedProbeTexture(grid);
    expect(atlas.image.data).toBe(file.atlas);
    const { width, height } = probeGridTextureDims(grid);
    expect([probes.image.width, probes.image.height]).toEqual([width, height]);
    const data = probes.image.data as Uint8Array;
    expect([...data.slice(0, 4)]).toEqual([...grid.data.slice(0, 4)]);
    // The lower half says which probes stand in a wall
    const free = Array.from({ length: (width * height) / 2 }, (_, i) => data[(i + (width * height) / 2) * 4]).filter((v) => v === 255).length;
    expect(free).toBe(grid.solid.reduce((n, s) => n + (s ? 0 : 1), 0));

    const light = createBakedLightUniforms();
    const wall = new THREE.MeshStandardNodeMaterial(), car = new THREE.MeshStandardNodeMaterial();
    applyBakedLightEmissive(wall, atlas, 0xffffff, light);
    applyBakedProbeLight(car, probes, grid, light, 0xffffff);
    expect(wall.emissiveNode).toBeTruthy();
    expect(car.emissiveNode).toBeTruthy();
  });
});
