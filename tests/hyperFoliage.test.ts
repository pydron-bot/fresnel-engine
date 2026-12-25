import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  buildHyperSpeciesGeometry,
  HYPER_SPECIES,
  selectTreeLod,
  type HyperLodThresholds,
} from '../src/webgpu/foliage/hyperTrees';
import { FOLIAGE_KINDS } from '../src/webgpu/foliage/foliageKinds';
import { buildHyperTextureLibrary, dilateAlphaBleed } from '../src/webgpu/foliage/hyperTextures';
import {
  buildFlowerClumpGeometry,
  buildGrassClumpGeometry,
  buildGroundcoverGeometry,
  buildHedgeGeometry,
  buildShrubGeometry,
  buildTallGrassGeometry,
  buildUnderFernGeometry,
} from '../src/webgpu/foliage/hyperUndergrowth';
import {
  BIOME_TREE_SPECIES,
  buildBiomeSpeciesGeometry,
  buildBiomeTextureLibrary,
  buildBoulderVariant,
} from '../src/webgpu/foliage/hyperBiomes';

describe('hyper-foliage botanical geometry & LOD', () => {
  it('generates valid matched 3-tier mesh LODs with monotonic triangle reduction for all 4 species', () => {
    for (const sp of HYPER_SPECIES) {
      const g = buildHyperSpeciesGeometry(sp);
      const [t0, t1, t2] = g.tris;
      expect(t0, `${sp} LOD0 > LOD1`).toBeGreaterThan(t1);
      expect(t1, `${sp} LOD1 > LOD2`).toBeGreaterThan(t2);
      expect(t2, `${sp} LOD2 > 0`).toBeGreaterThan(0);
      expect(g.radius).toBeGreaterThan(2);
      expect(g.height).toBeGreaterThan(5);

      for (let tier = 0; tier < 3; tier++) {
        const geo = g.lod[tier];
        const pos = geo.attributes.position;
        const nrm = geo.attributes.normal;
        const uv = geo.attributes.uv;
        const col = geo.attributes.color;
        const fol = geo.attributes.aFoliage;
        expect(pos && nrm && uv && col && fol).toBeTruthy();
        expect(pos.count).toBe(nrm.count);
        expect(pos.count).toBe(fol.count);
        for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(pos.count / 200))) {
          expect(Number.isFinite(pos.getX(i))).toBe(true);
          expect(Number.isFinite(pos.getY(i))).toBe(true);
          expect(Number.isFinite(pos.getZ(i))).toBe(true);
          const nLen = Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
          expect(nLen).toBeGreaterThan(0.95);
          expect(nLen).toBeLessThan(1.05);
          const leafMask = fol.getX(i);
          expect(leafMask === 0 || leafMask === 1).toBe(true);
          expect(fol.getW(i)).toBeGreaterThanOrEqual(0.2);
          expect(fol.getW(i)).toBeLessThanOrEqual(1.01);
        }
        geo.dispose();
      }
    }
  });

  it('selectTreeLod handles hysteresis, complementary Bayer fade pairs, force override, and impostor toggle', () => {
    const thr: HyperLodThresholds = { t01: 0.045, t12: 0.011, t23: 0.0038 };

    // Pure discrete tiers
    expect(selectTreeLod(0.1, thr, 0, { smoothBand: 0 }).tier).toBe(0);
    expect(selectTreeLod(0.025, thr, 1, { smoothBand: 0 }).tier).toBe(1);
    expect(selectTreeLod(0.006, thr, 2, { smoothBand: 0 }).tier).toBe(2);
    expect(selectTreeLod(0.001, thr, 3, { smoothBand: 0 }).tier).toBe(3);

    // Hysteresis keeps tier 0 slightly below threshold and prevents flickering
    expect(selectTreeLod(thr.t01 * 0.94, thr, 0, { smoothBand: 0 }).tier).toBe(0);
    expect(selectTreeLod(thr.t01 * 0.94, thr, 1, { smoothBand: 0 }).tier).toBe(1);

    // Smooth complementary Bayer cross-fade band pairs sum cleanly (w_hi = -w_lo)
    const mid01 = selectTreeLod(thr.t01, thr, 0, { smoothBand: 0.14 });
    expect(mid01.w0).toBeGreaterThan(0);
    expect(mid01.w1).toBeLessThan(0);
    expect(mid01.w0).toBeCloseTo(-mid01.w1, 5);
    expect(mid01.w2).toBe(0);
    expect(mid01.w3).toBe(0);

    const mid23 = selectTreeLod(thr.t23, thr, 2, { smoothBand: 0.14, impostors: true });
    expect(mid23.w2).toBeGreaterThan(0);
    expect(mid23.w3).toBeLessThan(0);
    expect(mid23.w2).toBeCloseTo(-mid23.w3, 5);

    // Disabling impostors clamps far trees to LOD 2
    expect(selectTreeLod(0.0005, thr, 2, { impostors: false, smoothBand: 0 }).tier).toBe(2);

    // Forced tier overrides projected area
    for (const force of [0, 1, 2, 3]) {
      const res = selectTreeLod(0.0001, thr, 0, { forceLod: force });
      expect(res.tier).toBe(force);
    }
  });

  it('dilateAlphaBleed fills transparent neighbor RGB without modifying alpha', () => {
    const S = 5;
    const rgba = new Uint8Array(S * S * 4);
    const center = (2 * S + 2) * 4;
    rgba[center] = 80;
    rgba[center + 1] = 160;
    rgba[center + 2] = 40;
    rgba[center + 3] = 255;

    dilateAlphaBleed(rgba, S, 2, 16);
    const adj = (2 * S + 3) * 4;
    expect(rgba[adj]).toBe(80);
    expect(rgba[adj + 1]).toBe(160);
    expect(rgba[adj + 2]).toBe(40);
    expect(rgba[adj + 3]).toBe(0);
  });

  it('bakes complete procedural botanical texture library with cutouts and edge-bled RGB', () => {
    const lib = buildHyperTextureLibrary(64, 64);
    // 12 bark + 3 foliageAtlas + 3 undergrowthAtlas + 3 floor = 21 active textures (down from 30+)
    expect(lib.allTextures.length).toBe(21);
    for (const sp of HYPER_SPECIES) {
      const leaf = lib.foliage[sp].albedo.image.data as Uint8Array;
      let opaque = 0;
      let transparent = 0;
      let bledZeroRgb = 0;
      for (let i = 0; i < leaf.length; i += 4) {
        if (leaf[i + 3] > 180) opaque++;
        if (leaf[i + 3] < 10) transparent++;
        if (leaf[i + 3] < 10 && (leaf[i] + leaf[i + 1] + leaf[i + 2]) === 0) bledZeroRgb++;
      }
      expect(opaque, `${sp} has opaque leaf pixels`).toBeGreaterThan(200);
      expect(transparent, `${sp} has transparent cutout pixels`).toBeGreaterThan(200);
      expect(bledZeroRgb, `${sp} dilated margin prevents black fringes`).toBeLessThan(transparent);
    }
    expect(lib.foliageAtlas.albedo.image.width).toBe(128);
    expect(lib.undergrowthAtlas.albedo.image.width).toBe(256);
    expect(lib.vramBytes).toBeGreaterThan(0);
    lib.dispose();
  });

  it('keeps per-tree LOD budgets lean and builds valid undergrowth geometries', () => {
    // Verify massive budget reduction vs v1 (oak was 4560, spruce was 3758)
    const oak = buildHyperSpeciesGeometry('oak');
    const spruce = buildHyperSpeciesGeometry('spruce');
    expect(oak.tris[0]).toBeLessThan(2600);
    expect(oak.tris[1]).toBeLessThan(1000);
    expect(spruce.tris[0]).toBeLessThan(2200);
    oak.lod.forEach((g) => g.dispose());
    spruce.lod.forEach((g) => g.dispose());

    const parts = [
      { name: 'grass', geo: buildGrassClumpGeometry(), maxTris: 30 },
      { name: 'tallGrass', geo: buildTallGrassGeometry(), maxTris: 40 },
      { name: 'shrub', geo: buildShrubGeometry(), maxTris: 60 },
      { name: 'hedge', geo: buildHedgeGeometry(), maxTris: 120 },
      { name: 'flowers', geo: buildFlowerClumpGeometry(), maxTris: 24 },
      { name: 'groundcover', geo: buildGroundcoverGeometry(), maxTris: 24 },
      { name: 'fern', geo: buildUnderFernGeometry(), maxTris: 32 },
    ];
    for (const { name, geo, maxTris } of parts) {
      const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
      expect(tris, `${name} tri budget`).toBeGreaterThan(0);
      expect(tris, `${name} tri budget`).toBeLessThanOrEqual(maxTris);
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      expect(pos && nrm && geo.attributes.color && geo.attributes.uv).toBeTruthy();
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        const nl = Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
        expect(nl).toBeGreaterThan(0.95);
        expect(nl).toBeLessThan(1.05);
      }
      geo.dispose();
    }
  });

  it('builds RDR2 mountain & tropical biome species (pine, snag, palm, fanPalm) with lean LODs and packed atlases', () => {
    for (const sp of BIOME_TREE_SPECIES) {
      const bg = buildBiomeSpeciesGeometry(sp);
      const [t0, t1, t2] = bg.tris;
      expect(t0, `${sp} LOD0 > LOD1`).toBeGreaterThan(t1);
      expect(t1, `${sp} LOD1 > LOD2`).toBeGreaterThan(t2);
      expect(t0, `${sp} lean LOD0`).toBeLessThan(1800);
      bg.lod.forEach((g) => g.dispose());
    }
    const bt = buildBiomeTextureLibrary(64, 64);
    expect(bt.leafAtlas.albedo.image.width).toBe(128);
    expect(bt.underAtlas.albedo.image.width).toBe(256);
    expect(bt.vramBytes).toBeGreaterThan(0);
    // Regression guard: ensure EVERY quadrant in leafAtlas (palm, fanPalm, pine, tropical) has real opaque pixels!
    const lData = bt.leafAtlas.albedo.image.data as Uint8Array;
    const lW = bt.leafAtlas.albedo.image.width;
    const half = lW / 2;
    for (const [name, qx, qy] of [['palm', 0, 0], ['fanPalm', 1, 0], ['pine', 0, 1], ['tropical', 1, 1]] as const) {
      let opaque = 0;
      for (let y = 0; y < half; y++) {
        for (let x = 0; x < half; x++) {
          if (lData[((qy * half + y) * lW + (qx * half + x)) * 4 + 3] > 180) opaque++;
        }
      }
      expect(opaque, `${name} atlas quadrant has opaque foliage pixels`).toBeGreaterThan(150);
    }
    bt.dispose();
  });

  it('produces genuinely distinct variant 0 vs variant 1 skeletons and 3 distinct rock archetypes', () => {
    for (const sp of HYPER_SPECIES) {
      const a = buildHyperSpeciesGeometry(sp, 0);
      const b = buildHyperSpeciesGeometry(sp, 1);
      expect(a.height !== b.height || a.tris[0] !== b.tris[0] || a.radius !== b.radius, `${sp} variants differ`).toBe(true);
      a.lod.forEach((g) => g.dispose());
      b.lod.forEach((g) => g.dispose());
    }
    for (const sp of BIOME_TREE_SPECIES) {
      const a = buildBiomeSpeciesGeometry(sp, 0);
      const b = buildBiomeSpeciesGeometry(sp, 1);
      expect(a.height !== b.height || a.tris[0] !== b.tris[0], `${sp} biome variants differ`).toBe(true);
      a.lod.forEach((g) => g.dispose());
      b.lod.forEach((g) => g.dispose());
    }
    const rocks = ([0, 1, 2] as const).map((v) => buildBoulderVariant(v));
    const maxY = rocks.map((r) => { r.computeBoundingBox(); return r.boundingBox!.max.y; });
    expect(Math.max(...maxY) - Math.min(...maxY)).toBeGreaterThan(0.25);
    rocks.forEach((r) => r.dispose());
  });

  /** Triangles as corner triples, wood and leaves apart. */
  function split(g: THREE.BufferGeometry) {
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), fol = g.getAttribute('aFoliage');
    const wood: THREE.Vector3[][] = [], leaves: { at: THREE.Vector3[]; u: number[]; v: number[] }[] = [];
    for (let i = 0; i < pos.count; i += 3) {
      const at = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k));
      if (fol.getX(i) === 0) wood.push(at);
      else leaves.push({ at, u: [0, 1, 2].map((k) => uv.getX(i + k) * 2), v: [0, 1, 2].map((k) => uv.getY(i + k) * 2 - 1) });
    }
    return { wood, leaves };
  }

  it('grows every spray of pine needles on a branch that is drawn, at every level of detail', () => {
    const tri = new THREE.Triangle(), near = new THREE.Vector3();
    for (const variant of [0, 1] as const) {
      const pine = buildBiomeSpeciesGeometry('pine', variant);
      for (const [name, g] of [['near', pine.lod[0]], ['middle', pine.lod[1]], ['far', pine.lod[2]], ['picture', pine.far]] as const) {
        const { wood, leaves } = split(g);
        const toWood = (p: THREE.Vector3): number => Math.min(...wood.map(([a, b, c]) => tri.set(a, b, c).closestPointToPoint(p, near).distanceTo(p)));
        let checked = 0;
        for (const { at, u, v } of leaves) {
          // Where the needles start, a fifth of the way up the middle of the picture, and half-way along it: wherever an edge of
          // the sheet crosses the middle line there must be wood right under it.
          for (let k = 0; k < 3; k++) {
            const m = (k + 1) % 3;
            if ((u[k] - 0.5) * (u[m] - 0.5) > 1e-9) continue;
            const across = Math.abs(u[m] - u[k]) < 1e-6 ? 0 : (0.5 - u[k]) / (u[m] - u[k]);
            const up = v[k] + (v[m] - v[k]) * across;
            if (up > 0.6) continue;
            checked++;
            expect(toWood(at[k].clone().lerp(at[m], across)), `${name}, variant ${variant}, ${up.toFixed(2)} up a spray`).toBeLessThan(0.12);
          }
        }
        expect(checked, `${name}: sprays looked at`).toBeGreaterThan(30);
      }
      for (const g of [...pine.lod, pine.far]) g.dispose();
    }
  });

  it('leaves no clump of an open crown without a branch to it', () => {
    const tri = new THREE.Triangle(), near = new THREE.Vector3();
    /** The clump furthest from any wood: how far the nearest corner or edge middle of a leaf triangle is from it, at worst. */
    const loosest = (source: THREE.BufferGeometry, leaf: (g: THREE.BufferGeometry, i: number) => boolean): number => {
      const g = source.index ? source.toNonIndexed() : source, pos = g.getAttribute('position');
      const wood: THREE.Vector3[][] = [], leaves: THREE.Vector3[][] = [];
      for (let i = 0; i < pos.count; i += 3) (leaf(g, i) ? leaves : wood).push([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k)));
      return Math.max(...leaves.map(([a, b, c]) => Math.min(...[a, b, c, a.clone().lerp(b, 0.5), b.clone().lerp(c, 0.5), c.clone().lerp(a, 0.5)]
        .map((p) => Math.min(...wood.map(([d, e, f]) => tri.set(d, e, f).closestPointToPoint(p, near).distanceTo(p)))))));
    };
    for (const lod of [0, 1, 2] as const) {
      expect(loosest(FOLIAGE_KINDS.pine.build(lod), (g, i) => g.getAttribute('aSkin').getW(i) > 0), `field pine ${lod}`).toBeLessThan(1.4);
      expect(loosest(buildHyperSpeciesGeometry('birch').lod[lod], (g, i) => g.getAttribute('aFoliage').getX(i) > 0.5), `birch ${lod}`).toBeLessThan(1.4);
    }
  });

  it('gives needles and the wood under them the same sway, so wind never parts them', () => {
    for (const species of ['pine', 'snag'] as const) {
      for (const g of buildBiomeSpeciesGeometry(species).lod) {
        const pos = g.getAttribute('position'), fol = g.getAttribute('aFoliage');
        for (let i = 0; i < pos.count; i++) {
          expect(fol.getZ(i)).toBeCloseTo(Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i)) / 4.5), 5);
        }
        g.dispose();
      }
    }
  });

  it('keeps a pine as full from the side when it is drawn with fewer triangles', () => {
    for (const variant of [0, 1] as const) {
      const { lod, far, tris } = buildBiomeSpeciesGeometry('pine', variant);
      expect(tris[1]).toBeLessThan(460);
      expect(tris[2]).toBeLessThan(145);
      const area = lod.map((g) => split(g).leaves.reduce((sum, { at: [a, b, c] }) => sum + Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2, 0));
      expect(area[1] / area[0]).toBeGreaterThan(0.62);
      expect(area[2] / area[0]).toBeGreaterThan(0.5);
      for (const g of [...lod, far]) g.dispose();
    }
  });
});
