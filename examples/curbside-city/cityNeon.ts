/**
 * The City's buildings as the original dresses them (6.8.0, look parity), from its per-building plan (`cityPlan.ts`):
 * - roofs in their own colours (tar, gravel, metal, garden, membrane, terracotta, helipad) inside a rim of the wall's
 *   paint, as `cityMesh.ts`'s roof shader draws them (the port's grey roof slab and parapet are off on these lots);
 * - shopfront awnings in the district's colours, and along some a neon tube with its coloured light on the pavement;
 * - rooftop neon: tubes on the street edges, down the corners where two lit edges meet, a lit sign leaning back over
 *   the roof, halos on the roof and over the street; steady, flickering, chasing, colour-cycling or sweeping, lit at
 *   night (and faintly by day), as `propMaterial` animates them;
 * - the neon's sources for the wet-road reflections (`neonReflect.ts` neonSources).
 *
 * Four draws whatever the city's size: the roofs (two instanced quads a building), the tubes and signs, the awnings
 * (instanced boxes) and the halos (instanced additive quads). Tubes, awnings and halos are packed each time the camera
 * crosses a 32 m cell to those within `range` of it, so a phone pays only for what is near.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, float, Fn, fract, floor, max, min, mix, positionGeometry, positionLocal, positionWorld, select, sin, smoothstep, step, texture, uv, vec2, vec3, vec4, dot, length } from 'three/tsl';
import { allAtOnce, type Steps } from '../../src/index';
import { registerPrewarmTextures } from '../../src/webgpu/core/prewarmTextures';
import { GROUND_FLOOR, wallLayout, getMapLotHeight, pixelGlyphRows, powerAt, worldLight, type CityMapFile, type MapLotDef } from '../../src/kits/urban/index';
import { islandEnv, sheetV, ubNoise } from './island/ubTsl';
import { neonHaloFadeNode, type NeonHaloFade } from './neonLights';
import {
  AWNING_DEPTH,
  AWNING_HEIGHT,
  awningSign,
  hexRgb,
  SHOP_WORDS,
  NEON_ANIM,
  planCity,
  roofColour,
  wallColour,
  type BuildingLook,
  type PlanBuilding,
  type PlanMap,
  type RoofNeon,
  type Side,
} from './cityPlan';
import { textureContext } from '../../src/core/paper';

/** TSL graphs mix node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const OUTWARD: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Neon glow (`cityMesh.ts`): rooftop tubes, roof signs, shop tubes. */
const ROOF_TUBE_GLOW = 0.8;
const ROOF_SIGN_GLOW = 0.7;
const SHOP_TUBE_GLOW = 2.2;
/** Tube thickness, m: thick enough to read as a line from the camera above. */
const TUBE = 0.2;
const HALO_PIECE = 7;
const SIGN_HEIGHT = 1.5;
const SIGN_LEAN = 0.95;
const BILLBOARD_HEIGHT = 2.4;
/** The roof's painted rim, m (`roofSurface`: the parapet's edge in the wall's colour × 1.12). */
const RIM = 0.34;
/** How far a building's contact shade reaches over the pavement, m. */
const CONTACT_REACH = 2.6;
/** Packing cells, m. */
const CELL = 32;

/** One thing to draw: a matrix, a linear colour, and (tubes) the neon's glow, animation, flicker and painted flag. */
interface Item {
  m: THREE.Matrix4;
  rgb: [number, number, number];
  neon?: [glow: number, anim: number, flicker: number, painted: number];
  cx: number;
  cz: number;
}

/** Linear rgb of an sRGB hex, times `k` (three's `Color.set(hex).multiplyScalar(k)`). */
function lin(hex: string, k = 1): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
}

export interface CityNeonSources {
  /** Packed `[x, z, height, length, r, g, b]` (linear), `NeonReflectRenderer`'s layout. */
  readonly sources: Float32Array;
}

/**
 * Pack items into an instanced mesh (count = items in range). `glow` (tubes) goes in the `aNeon` attribute.
 */
class Packed {
  readonly mesh: THREE.InstancedMesh;
  private readonly colour: THREE.InstancedBufferAttribute;
  private readonly glow: THREE.InstancedBufferAttribute | null;
  private readonly cells = new Map<number, number[]>();

  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    private readonly items: Item[],
    withGlow: boolean,
    name: string,
  ) {
    const n = Math.max(1, items.length);
    this.colour = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.colour.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTint', this.colour);
    this.glow = withGlow ? new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4) : null;
    if (this.glow) {
      this.glow.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aNeon', this.glow);
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    items.forEach((it, i) => {
      const key = Math.floor(it.cx / CELL) * 100003 + Math.floor(it.cz / CELL);
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
    this.mesh.count = 0;
  }

  /** Fill the mesh with the items within `range` of (x, z) (whole cells); all of them when `range` is Infinity. */
  pack(x: number, z: number, range: number): void {
    let k = 0;
    const put = (i: number) => {
      const it = this.items[i];
      this.mesh.setMatrixAt(k, it.m);
      this.colour.setXYZ(k, it.rgb[0], it.rgb[1], it.rgb[2]);
      if (this.glow && it.neon) this.glow.setXYZW(k, it.neon[0], it.neon[1], it.neon[2], it.neon[3]);
      k++;
    };
    if (!Number.isFinite(range)) for (let i = 0; i < this.items.length; i++) put(i);
    else {
      const r = Math.ceil(range / CELL);
      const cx = Math.floor(x / CELL);
      const cz = Math.floor(z / CELL);
      for (let a = cx - r; a <= cx + r; a++) {
        for (let b = cz - r; b <= cz + r; b++) {
          const list = this.cells.get(a * 100003 + b);
          if (list) for (const i of list) put(i);
        }
      }
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colour.needsUpdate = true;
    if (this.glow) this.glow.needsUpdate = true;
  }

  get total(): number {
    return this.items.length;
  }
}

/** The neon's emission (`propMaterial`): `neon × glow × (0.12 + night)`, with the sign animations and the flicker. */
function neonEmissive(): N {
  return Fn(() => {
    const g = attribute('aNeon', 'vec4') as N;
    const tint = attribute('aTint', 'vec3') as N;
    const t = worldLight.time as N;
    const night = worldLight.night as N;
    const wp = positionWorld as N;
    const seed = fract(sin(dot(floor(wp.xz.div(32)) as N, vec2(12.9898, 78.233)) as N).mul(43758.5453)) as N;
    const anim = g.y;
    const glowK = g.x.toVar();
    // A tired tube: now and then it stutters.
    const burst = step(0.88, fract(t.mul(0.23).add(seed.mul(7))));
    glowK.mulAssign(select(g.z.greaterThan(0.5), float(1).sub(burst.mul(0.8).mul(step(0.45, fract(t.mul(11).add(seed.mul(3)))))), float(1)));
    const along = wp.x.add(wp.z);
    // Chase lights: bright bands running along the tube.
    glowK.mulAssign(select(abs(anim.sub(2)).lessThan(0.5), float(0.3).add(step(0.5, fract(along.mul(1.1).sub(t.mul(1.6)).add(seed))).mul(0.7)), float(1)));
    // Sweep: lights up along its length, holds, goes out, starts again.
    const sw = fract(t.mul(0.22).add(seed)).mul(1.5);
    const at = fract(along.mul(0.11));
    glowK.mulAssign(select(abs(anim.sub(3)).lessThan(0.5), select(sw.lessThan(1.25).and(at.lessThan(sw)), float(1), float(0.12)), float(1)));
    // Colour cycle: the hue turns through its channel rotations.
    const cy = fract(t.mul(0.11).add(seed)).mul(3);
    const cyc = select(cy.lessThan(1), mix(tint, tint.gbr, smoothstep(0.6, 1, cy)), select(cy.lessThan(2), mix(tint.gbr, tint.brg, smoothstep(1.6, 2, cy)), mix(tint.brg, tint, smoothstep(2.6, 3, cy))));
    const neon = select(abs(anim.sub(1)).lessThan(0.5), cyc, tint);
    // A painted sign's neon fades in with the night (by day it shows its paint).
    const day = float(1).sub(smoothstep(0.25, 0.75, night));
    glowK.mulAssign(select(g.w.greaterThan(0.5), float(1).sub(day), float(1)));
    return neon.mul(glowK).mul(float(0.12).add(night)).mul(powerAt(wp.xz));
  })();
}

/** Lit material for neon tubes & painted rooftop billboards (`BILLBOARD_GLSL`, `cityMesh.ts:569-637`). */
function tubeAndBillboardMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  m.name = 'curbside-neon-tubes';
  m.colorNode = Fn(() => {
    const g = attribute('aNeon', 'vec4') as N;
    const acc = attribute('aTint', 'vec3') as N;
    const isPainted = g.w.greaterThan(0.5);
    const night = worldLight.night as N;
    const day = float(1).sub(smoothstep(0.25, 0.75, night));

    // Procedural 4-design painted billboard advert by day (`cityMesh.ts:569-637`)
    const st = uv() as N; // 0..1 across sign face
    const wp = positionWorld as N;
    const seed = fract(sin(dot(floor(wp.xz.div(16)) as N, vec2(12.9898, 78.233)) as N).mul(43758.5453)) as N;
    const design = floor(seed.mul(4.0));
    const paper = vec3(0.82, 0.80, 0.74);
    const ink = vec3(0.03, 0.03, 0.05);
    const acc2 = max(acc.gbr, vec3(0.08));

    // Picture on left half (st.x < 0.42), 2 copy word-block rows on right half (st.x > 0.46)
    const picUv = vec2(st.x.sub(0.24).mul(2.4), st.y.sub(0.5).mul(2.2));
    const picR = length(picUv);
    // Design 0: diagonal stripes + paper/accent roundel
    const d0 = mix(
      mix(acc, acc2, step(0.5, fract(st.x.mul(5.0).add(st.y.mul(3.0))))),
      select(picR.lessThan(0.45), acc, paper),
      step(picR, 0.78),
    );
    // Design 1: solid accent + smiling face
    const eye = length(vec2(abs(picUv.x).sub(0.22), picUv.y.sub(0.16))).lessThan(0.09);
    const smile = abs(length(vec2(picUv.x, picUv.y.add(0.05))).sub(0.28)).lessThan(0.06).and(picUv.y.lessThan(-0.08));
    const d1 = select(picR.lessThan(0.75), select(eye.or(smile), ink, vec3(0.86, 0.58, 0.42)), acc);
    // Design 2: paper ground + concentric brand target
    const d2 = select(picR.lessThan(0.28), acc2, select(picR.lessThan(0.54), paper, select(picR.lessThan(0.78), acc, paper)));
    // Design 3: sunset bands + golden sun
    const bandT = floor(st.y.mul(6.0)).div(5.0);
    const d3 = select(picR.lessThan(0.56), vec3(1.0, 0.85, 0.30), mix(vec3(0.95, 0.42, 0.10), acc, bandT));

    const bg = select(design.lessThan(0.5), d0, select(design.lessThan(1.5), d1, select(design.lessThan(2.5), d2, d3))).toVar();
    // 2 rows of procedural copy text blocks on right half
    const inRow1 = st.x.greaterThan(0.46).and(st.x.lessThan(0.92)).and(st.y.greaterThan(0.56)).and(st.y.lessThan(0.74));
    const inRow2 = st.x.greaterThan(0.46).and(st.x.lessThan(0.82)).and(st.y.greaterThan(0.26)).and(st.y.lessThan(0.42));
    const wordGap = step(0.26, fract(st.x.mul(14.0).add(seed.mul(7.0))));
    const copyInk = select(design.lessThan(0.5).or(abs(design.sub(2)).lessThan(0.5)), ink, paper);
    bg.assign(select(inRow1.or(inRow2).and(wordGap.greaterThan(0.5)), copyInk, bg));
    // Crisp dark ink border frame
    const onBorder = st.x.lessThan(0.04).or(st.x.greaterThan(0.96)).or(st.y.lessThan(0.06)).or(st.y.greaterThan(0.94));
    bg.assign(select(onBorder, ink, bg));

    const outCol = select(isPainted, mix(acc, bg, day), acc);
    return vec4(outCol, 1);
  })();
  m.emissiveNode = neonEmissive();
  return m;
}

/**
 * Roof surface detail material (`cityMesh.ts:1076-1230`): tar felt seams, gravel speckle, standing-seam metal +
 * skylights, garden timber deck + planter beds, membrane welded sheets + walkway pads, helipad circle/ring/H +
 * blinking perimeter lights, plus Hospital red cross, Police blue band, Arts murals and Downtown logos.
 * `aNeon` = `[roofKindId (0=rim,1=tar,2=gravel,3=metal,4=garden,5=membrane,6=helipad), seed, civicId, minHalfSize]`.
 */
function roofDetailMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0.04 });
  m.name = 'curbside-city-roofs';
  m.colorNode = Fn(() => {
    const base = attribute('aTint', 'vec3') as N;
    const info = attribute('aNeon', 'vec4') as N;
    const kind = info.x;
    const seed = info.y;
    const civic = info.z;
    const wp = positionWorld.xz as N;
    const lp = uv().sub(0.5).mul(2.0) as N; // -1..+1 across roof quad
    const c = base.toVar();

    // 1: Tar felt seams (0.95 m) + tar patches
    const tarSeam = float(1.0).sub(step(0.92, fract(wp.x.div(0.95))).mul(0.22));
    const tarPatch = ubNoise(wp.div(3.2).add(vec2(1.7, 0.9)));
    const tarC = base.mul(tarSeam).mul(select(tarPatch.greaterThan(0.84), float(0.82), float(1.0)));

    // 2: Gravel speckle
    const gravN = ubNoise(wp.mul(0.8).add(vec2(2.3, 1.1)));
    const gravFine = fract(sin(dot(floor(wp.mul(8.0)) as N, vec2(12.9898, 78.233))).mul(43758.5453));
    const gravC = base.mul(float(0.86).add(gravN.mul(0.18)).add(gravFine.sub(0.5).mul(0.12)));

    // 3: Metal standing-seam ribs (0.55 m) + skylights
    const rib = float(0.92).add(step(0.14, fract(wp.x.div(0.55))).mul(0.10));
    const skyCell = vec2(fract(wp.x.div(6.0)), fract(wp.y.div(4.0)));
    const inSky = skyCell.x.greaterThan(0.28).and(skyCell.x.lessThan(0.72)).and(skyCell.y.greaterThan(0.28)).and(skyCell.y.lessThan(0.72));
    const metalC = select(inSky, vec3(0.38, 0.48, 0.56), base.mul(rib));

    // 4: Garden — pale gravel base, central timber deck (|lp.x| < 0.22), raised planter beds with flowers
    const onDeck = abs(lp.x).lessThan(0.22);
    const plank = float(0.9).add(step(0.15, fract(wp.y.div(0.22))).mul(0.1));
    const bedU = fract(wp.x.div(4.0));
    const bedV = fract(wp.y.div(3.0));
    const inRim = bedU.greaterThan(0.10).and(bedU.lessThan(0.90)).and(bedV.greaterThan(0.14)).and(bedV.lessThan(0.86));
    const inBed = bedU.greaterThan(0.16).and(bedU.lessThan(0.84)).and(bedV.greaterThan(0.22)).and(bedV.lessThan(0.78));
    const flower = step(0.84, fract(sin(dot(floor(wp.mul(3.0)) as N, vec2(41.1, 17.7))).mul(9137.3)));
    const bedCol = mix(base, select(seed.greaterThan(0.5), vec3(0.84, 0.22, 0.34), vec3(0.90, 0.68, 0.14)), flower);
    const gardenC = select(onDeck, vec3(0.32, 0.19, 0.09).mul(plank), select(inBed, bedCol, select(inRim, vec3(0.24, 0.14, 0.08), vec3(0.42, 0.40, 0.36))));

    // 5: Membrane — 2.0 m single-ply sheets + welded lap seams + spine walkway pads
    const sheetVar = float(0.95).add(fract(sin(floor(wp.x.div(2.0)).mul(17.3)).mul(4375.5)).mul(0.08));
    const seam = float(1.0).sub(step(0.93, fract(wp.x.div(2.0))).mul(0.2));
    const onWalk = abs(lp.x).lessThan(0.12).and(abs(lp.y).lessThan(0.82)).and(fract(wp.y.div(1.5)).lessThan(0.72));
    const memC = base.mul(sheetVar).mul(seam).mul(select(onWalk, float(0.74), float(1.0)));

    // 6: Helipad — dark landing circle, yellow ring, crisp white H, dashed safety border
    const r = length(lp);
    const inCircle = r.lessThan(0.76);
    const onYellowRing = abs(r.sub(0.68)).lessThan(0.055);
    const inH = (abs(abs(lp.x).sub(0.22)).lessThan(0.07).and(abs(lp.y).lessThan(0.34)))
      .or(abs(lp.y).lessThan(0.065).and(abs(lp.x).lessThan(0.22)));
    const heliC = select(inH, vec3(0.86, 0.86, 0.82), select(onYellowRing, vec3(0.90, 0.56, 0.04), select(inCircle, vec3(0.06, 0.07, 0.08), base)));

    c.assign(select(abs(kind.sub(1)).lessThan(0.5), tarC, c));
    c.assign(select(abs(kind.sub(2)).lessThan(0.5), gravC, c));
    c.assign(select(abs(kind.sub(3)).lessThan(0.5), metalC, c));
    c.assign(select(abs(kind.sub(4)).lessThan(0.5), gardenC, c));
    c.assign(select(abs(kind.sub(5)).lessThan(0.5), memC, c));
    c.assign(select(abs(kind.sub(6)).lessThan(0.5), heliC, c));

    // Civic & district markings on flat roofs (kind > 0.5 and kind < 5.5)
    const isFlat = kind.greaterThan(0.5).and(kind.lessThan(5.5));
    // Hospital red cross (civic == 2)
    const inCross = (abs(lp.x).lessThan(0.18).and(abs(lp.y).lessThan(0.56))).or(abs(lp.y).lessThan(0.18).and(abs(lp.x).lessThan(0.56)));
    c.assign(select(isFlat.and(abs(civic.sub(2)).lessThan(0.5)).and(inCross), vec3(0.52, 0.03, 0.04), c));
    // Police blue band (civic == 1)
    const edgeDist = float(1.0).sub(max(abs(lp.x), abs(lp.y)));
    c.assign(select(isFlat.and(abs(civic.sub(1)).lessThan(0.5)).and(edgeDist.greaterThan(0.08)).and(edgeDist.lessThan(0.20)), vec3(0.04, 0.12, 0.42), c));
    // Arts rooftop murals (11% of arts flat roofs: civic == 3)
    const hasMural = isFlat.and(abs(civic.sub(3)).lessThan(0.5)).and(fract(seed.mul(13.7)).lessThan(0.11)).and(edgeDist.greaterThan(0.12));
    const mBand = floor(fract(lp.x.add(lp.y).mul(1.8)).mul(3.0));
    const muralC = select(mBand.lessThan(0.5), vec3(0.85, 0.15, 0.42), select(mBand.lessThan(1.5), vec3(0.08, 0.62, 0.72), vec3(0.92, 0.64, 0.10)));
    c.assign(select(hasMural, mix(c, muralC, 0.45), c));
    // Downtown ring logos (12% of downtown flat roofs: civic == 4)
    const hasLogo = isFlat.and(abs(civic.sub(4)).lessThan(0.5)).and(fract(seed.mul(19.3)).lessThan(0.12));
    const onLogoRing = abs(r.sub(0.52)).lessThan(0.08);
    c.assign(select(hasLogo.and(onLogoRing), mix(c, select(seed.greaterThan(0.5), vec3(0.12, 0.68, 0.82), vec3(0.45, 0.22, 0.85)), 0.55), c));

    // Weather-dependent roof darkening and snow dusting (smooth roofs hold more visible damp sheen).
    const snow = islandEnv.snow as N;
    const wet = (islandEnv.wetness as N).mul(float(1).sub(snow));
    const smoothRoof = select(abs(kind.sub(2)).lessThan(0.5), float(0.65), float(1.0));
    c.mulAssign(float(1).sub(wet.mul(0.22).mul(smoothRoof)));
    const snowTint = vec3(0.76, 0.8, 0.86);
    c.assign(mix(c, snowTint, snow.mul(select(isFlat, float(0.68), float(0.42)))));

    return vec4(c, 1);
  })();
  m.roughnessNode = Fn(() => {
    const info = attribute('aNeon', 'vec4') as N;
    const kind = info.x;
    const snow = islandEnv.snow as N;
    const wet = (islandEnv.wetness as N).mul(float(1).sub(snow));
    const isMetal = abs(kind.sub(3)).lessThan(0.5);
    const isGravel = abs(kind.sub(2)).lessThan(0.5);
    const baseRough = select(isMetal, float(0.62), select(isGravel, float(0.96), float(0.9)));
    const wetDrop = select(isGravel, wet.mul(0.32), wet.mul(0.56));
    return clamp(mix(baseRough.mul(float(1).sub(wetDrop)), float(0.92), snow), 0.28, 1);
  })();
  return m;
}

/** Characters a row of the shop-word atlas holds (the longest trade, DRY CLEAN / PHARMACY / HOSPITAL, is 9). */
const ATLAS_CHARS = 9;
/**
 * 1:1 5×7 pixel-font shop-word atlas (`src/world/pixelFont.ts`, matching Original Curbside `pixelFont.ts`):
 * one row per SHOP_WORDS entry, crisp 5×7 pixel glyphs (6 cols per char: 5 ink + 1 gap), white on black.
 */
function shopWordAtlas(): THREE.CanvasTexture {
  const pxW = 6;
  const pxH = 7;
  const cw = pxW * 6; // 36 px per char cell (5 cols + 1 gap)
  const rh = pxH * 7; // 49 px per row
  const c = document.createElement('canvas');
  c.width = cw * ATLAS_CHARS;
  c.height = rh * SHOP_WORDS.length;
  const ctx = textureContext(c)!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  SHOP_WORDS.forEach((w, row) => {
    const ry = row * rh;
    for (let k = 0; k < w.length; k++) {
      const ch = w[k];
      if (ch === ' ') continue;
      const rows = pixelGlyphRows(ch);
      const gx = k * cw;
      for (let r = 0; r < 7; r++) {
        const mask = rows[r];
        if (!mask) continue;
        for (let b = 0; b < 5; b++) {
          if ((mask >> (4 - b)) & 1) {
            ctx.fillRect(gx + b * pxW, ry + r * pxH, pxW, pxH);
          }
        }
      }
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.NearestFilter;
  return t;
}

/**
 * Awnings (`cityMesh.ts` awning()): the canvas in the awning's colour, cream stripes on some, a darker hem along the
 * street edge, and on about half the shop's trade in capitals across the top (dark ink on pale canvas, cream on dark).
 * `aNeon` holds (word, stripes + 2 × north-facing, letters, width).
 */
function awningMaterial(atlas: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  m.name = 'curbside-awnings';
  registerPrewarmTextures(m, atlas);
  m.colorNode = Fn(() => {
    const base = attribute('aTint', 'vec3') as N;
    const a = attribute('aNeon', 'vec4') as N;
    // (Not `positionLocal`: that has the awning's place in the town in it by now.)
    const l = positionGeometry as N;
    const width = a.w;
    // (Odd is striped. Half a step off, as 2 arrives as 1.99999 at some pixels.)
    const stripes = step(0.5, fract(a.y.add(0.5).mul(0.5)));
    const north = step(1.5, a.y);
    const at = vec2(l.x.mul(width), l.z.mul(AWNING_DEPTH));
    const cream = vec3(0.8, 0.76, 0.66);
    const c = mix(base, cream, stripes.mul(step(0.5, fract(at.x.div(0.7))))).toVar();
    c.assign(mix(c, base.mul(0.7), step(AWNING_DEPTH * 0.5 - 0.09, at.y)));
    // Read upright on screen: a north-facing awning's name is turned round.
    const p = at.mul(select(north.greaterThan(0.5), float(-1), float(1)));
    const len = a.z;
    const cols = len.mul(6).sub(1);
    const cwid = min(float(0.1), width.sub(0.4).div(max(cols, 1)));
    const ch = min(float(0.11), cwid.mul(1.3));
    const x = p.x.div(cwid).add(cols.mul(0.5));
    const y = p.y.add(ch.mul(3.5)).div(ch);
    const inWord = step(0, x).mul(step(x, cols)).mul(step(0, y)).mul(step(y, 7)).mul(step(0.5, len)).mul(step(0.45, l.y));
    c.assign(mix(c, base, inWord.mul(stripes)));
    const ink = select(dot(base, vec3(0.3, 0.55, 0.15)).greaterThan(0.4), vec3(0.05, 0.05, 0.06), cream);
    // The atlas: character cell = 6 columns; row = the word. The letters' feet are toward the street (y = 7).
    const glyph = texture(atlas, vec2(x.div(6).div(ATLAS_CHARS), sheetV(a.x, y.div(7).oneMinus(), SHOP_WORDS.length))).r;
    c.assign(mix(c, ink, inWord.mul(smoothstep(0.35, 0.65, glyph))));
    return vec4(c, 1);
  })();
  return m;
}

/** Additive light pools and halos, faded in with the night (`cityMesh.ts` glowMaterial). */
function haloMaterial(neonHaloFade?: NeonHaloFade | null): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.name = 'curbside-neon-halos';
  m.userData.noWorldLight = true;
  m.userData.keepSceneVelocity = true;
  m.colorNode = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2);
    const a = max(float(1).sub(d), 0);
    // Subtle atmospheric scatter boost on wet/rainy nights (dry nights stay 1:1).
    const mistGain = float(1).add((islandEnv.wetness as N).mul(0.22)).add((islandEnv.rain as N).mul(0.18));
    const base = (attribute('aTint', 'vec3') as N).mul(a.mul(a)).mul(worldLight.night as N).mul(mistGain).mul(powerAt(positionWorld.xz));
    // Only compiled in when `?neonLight=1` is active on High/Ultra WebGPU; default off stays character-for-character identical.
    return vec4(neonHaloFade ? base.mul(neonHaloFadeNode(positionWorld, neonHaloFade)) : base, 1);
  })();
  return m;
}

export interface CityNeon {
  readonly group: THREE.Group;
  /** The neon that can shine in the wet road (packed for `NeonReflectRenderer`). */
  readonly sources: Float32Array;
  /** Buildings dressed, lit roofs and lit shop tubes (for the HUD and tests). */
  readonly counts: { buildings: number; roofNeon: number; shopNeon: number; tubes: number; awnings: number; halos: number };
  /** The plan, by building (in the map's city-lot order). */
  readonly buildings: readonly PlanBuilding[];
  readonly looks: readonly BuildingLook[];
  /** Repack what is near the camera (only when it has moved to another cell or the range changed). */
  update(x: number, z: number, range: number): void;
  dispose(): void;
}

/** Box matrix for the unit box standing on its base (`cityMesh.ts` unitBox): base centre (x, y, z), size, a turn. */
function box(x: number, y: number, z: number, sx: number, sy: number, sz: number, q?: THREE.Quaternion): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  return q ? m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)) : m.makeScale(sx, sy, sz).setPosition(x, y, z);
}

/** A flat quad matrix on the ground (unit plane in XZ), centre (x, y, z), size (sx, sz). */
const flat = (x: number, y: number, z: number, sx: number, sz: number): THREE.Matrix4 => new THREE.Matrix4().makeScale(sx, 1, sz).setPosition(x, y, z);

export interface CityNeonOptions {
  /** Present only when `?neonLight=1` is active on High/Ultra WebGPU: fades pavement pools under active deferred lights. */
  neonHaloFade?: NeonHaloFade | null;
}

/**
 * Dress a map's city lots (null for a map with none). Everything sits on the roof the player sees: the rendered wall
 * height (`getMapLotHeight`: the port draws some districts taller than the map file).
 */
export const buildCityNeon = (map: CityMapFile, opts?: CityNeonOptions): CityNeon | null => allAtOnce(cityNeonSteps(map, opts));

/** {@link buildCityNeon} in small steps. */
export function* cityNeonSteps(map: CityMapFile, opts?: CityNeonOptions): Steps<CityNeon | null> {
  const plan = planCity(map as unknown as PlanMap);
  yield 'neon: planned';
  if (plan.buildings.length === 0) return null;
  const roofs: Item[] = [];
  const tubes: Item[] = [];
  const awnings: Item[] = [];
  const halos: Item[] = [];
  const trims: Item[] = [];
  const contacts: Item[] = [];
  const sources: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);
  let shopNeon = 0;
  let roofNeon = 0;

  for (const [i, b] of plan.buildings.entries()) {
    if (i % 60 === 59) yield 'neon: signs, awnings, ledges';
    const look = plan.looks[i];
    const lot = map.lots[b.lot] as MapLotDef;
    const h = getMapLotHeight(lot);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    // The roof: the wall's paint as the rim (kind=0), the detailed roof surface inside it (kind=1..6).
    // A terracotta roof is the pitched roof (`curbsideWorld.ts`), so it has no flat cap.
    if (look.roof !== 'terracotta') {
      const roofKindId =
        look.roof === 'tar' ? 1
          : look.roof === 'gravel' ? 2
            : look.roof === 'metal' ? 3
              : look.roof === 'garden' ? 4
                : look.roof === 'membrane' ? 5
                  : look.roof === 'helipad' ? 6 : 1;
      const civicId =
        lot.kind === 'police' ? 1
          : lot.kind === 'hospital' ? 2
            : b.district === 'arts' ? 3
              : b.district === 'downtown' ? 4
                : b.district === 'industrial' ? 5 : 0;
      const minHalf = Math.min(w, d) * 0.5;
      roofs.push({ m: flat(cx, h + 0.02, cz, w, d), rgb: lin(wallColour(b), 1.12), neon: [0, lot.seed, 0, minHalf], cx, cz });
      roofs.push({
        m: flat(cx, h + 0.03, cz, Math.max(0.1, w - 2 * RIM), Math.max(0.1, d - 2 * RIM)),
        rgb: lin(roofColour(look)),
        neon: [roofKindId, lot.seed, civicId, minHalf],
        cx,
        cz,
      });
    }
    contacts.push({ m: flat(cx, 0.092, cz, w + 2 * CONTACT_REACH, d + 2 * CONTACT_REACH), rgb: [w / 2, d / 2, Math.min(1, h / 9)], cx, cz });
    addTrim(b, h, look.roof === 'terracotta', trims);
    const face = (side: number) => (side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX);

    // Shopfronts: awnings sloping down and out, a neon tube along some, its light on the pavement.
    for (const s of look.shopfronts) {
      if (!s.awning) continue;
      const [ox, oz] = OUTWARD[s.side];
      const alongX = s.side === 0 || s.side === 2;
      const f = face(s.side);
      const mid = (s.from + s.to) / 2;
      const width = s.to - s.from;
      const ax = alongX ? mid : f + (ox * AWNING_DEPTH) / 2;
      const az = alongX ? f + (oz * AWNING_DEPTH) / 2 : mid;
      const slope = 0.28;
      const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(ox, oz)).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, slope));
      const sign = awningSign(s, b, map.seed);
      const len = sign.word >= 0 ? SHOP_WORDS[sign.word].length : 0;
      awnings.push({ m: box(ax, AWNING_HEIGHT - 0.1, az, width, 0.1, AWNING_DEPTH, q), rgb: lin(s.awning), neon: [sign.word, (sign.stripes ? 1 : 0) + (s.side === 0 ? 2 : 0), len, width], cx: ax, cz: az });
      if (!s.neon) continue;
      shopNeon++;
      const ex = alongX ? mid : f + ox * (AWNING_DEPTH + 0.05);
      const ez = alongX ? f + oz * (AWNING_DEPTH + 0.05) : mid;
      const drop = AWNING_HEIGHT - 0.1 - Math.sin(slope) * (AWNING_DEPTH / 2) - 0.12;
      tubes.push({ m: box(ex, drop, ez, alongX ? width : 0.08, 0.08, alongX ? 0.08 : width), rgb: lin(s.neon), neon: [SHOP_TUBE_GLOW, NEON_ANIM.steady, 0, 0], cx: ex, cz: ez });
      const gx = alongX ? mid : f + ox * 2.4;
      const gz = alongX ? f + oz * 2.4 : mid;
      halos.push({ m: flat(gx, 0.095, gz, alongX ? width + 2 : 4.2, alongX ? 4.2 : width + 2), rgb: lin(s.neon, 0.55), cx: gx, cz: gz });
      sources.push(alongX ? mid : f + ox * AWNING_DEPTH, alongX ? f + oz * AWNING_DEPTH : mid, AWNING_HEIGHT - 0.4, width, ...lin(s.neon));
    }

    const n = look.roofNeon;
    if (n) {
      roofNeon++;
      addRoofNeon(b, h, n, tubes, halos, sources);
    }
  }
  yield 'neon: signs, awnings, ledges';

  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const roofMesh = new Packed(quad.clone(), roofDetailMaterial(), roofs, true, 'curbside-city-roofs');
  const tubeMesh = new Packed(unit.clone(), tubeAndBillboardMaterial(), tubes, true, 'curbside-neon-tubes');
  yield 'neon: tubes, roofs';
  const atlas = shopWordAtlas();
  const awningMesh = new Packed(unit.clone(), awningMaterial(atlas), awnings, true, 'curbside-awnings');
  yield 'neon: awnings';
  const trimMesh = new Packed(unit.clone(), trimMaterial(), trims, true, 'curbside-building-trim');
  const contactMesh = new Packed(quad.clone(), contactMaterial(), contacts, false, 'curbside-building-contact');
  contactMesh.mesh.renderOrder = 0.5;
  const haloMesh = new Packed(quad.clone(), haloMaterial(opts?.neonHaloFade), halos, false, 'curbside-neon-halos');
  unit.dispose();
  quad.dispose();
  roofMesh.mesh.receiveShadow = true;
  awningMesh.mesh.receiveShadow = true;
  trimMesh.mesh.receiveShadow = true;
  haloMesh.mesh.renderOrder = 1;
  roofMesh.pack(0, 0, Infinity);
  const group = new THREE.Group();
  group.name = 'curbside-city-look';
  group.add(roofMesh.mesh, tubeMesh.mesh, awningMesh.mesh, haloMesh.mesh, trimMesh.mesh, contactMesh.mesh);

  let lastKey = NaN;
  let lastRange = -1;
  return {
    group,
    sources: new Float32Array(sources),
    counts: { buildings: plan.buildings.length, roofNeon, shopNeon, tubes: tubes.length, awnings: awnings.length, halos: halos.length },
    buildings: plan.buildings,
    looks: plan.looks,
    update(x, z, range) {
      const key = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
      if (key === lastKey && range === lastRange) return;
      lastKey = key;
      lastRange = range;
      tubeMesh.pack(x, z, range);
      awningMesh.pack(x, z, range);
      haloMesh.pack(x, z, range);
      contactMesh.pack(x, z, Math.min(range, 150));
      // Past this a ledge is thinner than a pixel.
      trimMesh.pack(x, z, Math.min(range, 150));
    },
    dispose() {
      group.removeFromParent();
      atlas.dispose();
      for (const p of [roofMesh, tubeMesh, awningMesh, haloMesh, trimMesh, contactMesh]) {
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        p.mesh.dispose();
      }
    },
  };
}

/** Coping, the ledge over the shops and (towers) the fins between window bays: what gives a building its outline. */
function addTrim(b: PlanBuilding, h: number, pitched: boolean, out: Item[]): void {
  const wall = wallColour(b);
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
  const pale = lin(wall, 0.7).map((c) => Math.min(0.8, c * 0.75 + 0.16)) as [number, number, number];
  /** A course round the building: `reach` out from the wall, two long and two short pieces that don't overlap. */
  const course = (y: number, tall: number, reach: number, sides: number, rgb: [number, number, number]) => {
    for (let side = 0; side < 4; side++) {
      if (!(sides & (1 << side))) continue;
      const [ox, oz] = OUTWARD[side];
      const alongX = side % 2 === 0;
      const x = cx + ox * (w + reach) * 0.5, z = cz + oz * (d + reach) * 0.5;
      out.push({ m: box(x, y, z, alongX ? w + 2 * reach : reach, tall, alongX ? reach : d), rgb, neon: [ox, oz, 0, 0], cx, cz });
    }
  };
  if (!pitched) {
    course(h - 0.14, 0.18, 0.2, 15, pale);
    course(h - 0.3, 0.16, 0.1, 15, pale.map((c) => c * 0.8) as [number, number, number]);
  }
  if (!b.civic && h > GROUND_FLOOR + 1.5) course(GROUND_FLOOR, 0.14, 0.12, b.street, pale);
  if (b.district !== 'downtown') return;
  for (let side = 0; side < 4; side++) {
    if (!(b.street & (1 << side))) continue;
    const [ox, oz] = OUTWARD[side];
    const alongX = side % 2 === 0;
    const { bays, bay } = wallLayout(alongX ? w : d, h, 'glass');
    for (let i = 0; i <= bays; i++) {
      const at = i * bay - (alongX ? w : d) / 2;
      const x = alongX ? cx + at : cx + ox * (w / 2 + 0.08);
      const z = alongX ? cz + oz * (d / 2 + 0.08) : cz + at;
      out.push({ m: box(x, GROUND_FLOOR + 0.14, z, alongX ? 0.12 : 0.16, h - GROUND_FLOOR - 0.44, alongX ? 0.16 : 0.12), rgb: pale, neon: [ox, oz, 1, 0], cx, cz });
    }
  }
}

/**
 * The soft shade where a building meets the pavement (the sky its walls hide), on every tier: a quad under each
 * building, fading out over `CONTACT_REACH`. `aTint` = the footprint's half size, m, and how tall it stands.
 */
function contactMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.name = 'curbside-building-contact';
  m.userData.noWorldLight = true;
  m.userData.keepSceneVelocity = true;
  m.colorNode = vec3(0.012, 0.014, 0.04);
  m.opacityNode = Fn(() => {
    const size = attribute('aTint', 'vec3') as N;
    const p = abs((uv() as N).sub(0.5)).mul(size.xy.add(CONTACT_REACH).mul(2));
    const away = length(max(p.sub(size.xy), 0)).div(CONTACT_REACH);
    const k = max(float(1).sub(away), 0);
    return k.mul(k).mul(size.z.mul(0.2).add(0.42)).mul(mix(float(1), float(0.75), worldLight.night as N));
  })();
  return m;
}

function trimMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  m.name = 'curbside-building-trim';
  const wall = attribute('aNeon', 'vec4') as N;
  // A ledge is in its own shade below. (Its own height, not `positionLocal`: that has its place in the town in it.) A
  // fin stands in the light from top to bottom.
  const lit = max(smoothstep(0, 0.35, positionGeometry.y as N), wall.z);
  m.colorNode = Fn(() => vec4((attribute('aTint', 'vec3') as N).mul(mix(float(0.62), float(1), lit)), 1))();
  // A ledge straddles the edge of its own wall's shadow, a texel or two wide: look the shadow up clear of the wall on
  // its sunny side and inside the building on its shaded side, or the edge shows as a row of dots.
  const out = vec3(wall.x, 0, wall.y);
  m.receivedShadowPositionNode = (positionWorld as N).add(out.mul(select(dot(out, islandEnv.sunDir as N).greaterThan(0), float(0.3), float(-0.45)))) as N;
  return m;
}

/** Rooftop neon (`cityMesh.ts` addRoofNeon): tubes on the street edges and corners, a leaning sign, halos. */
function addRoofNeon(b: PlanBuilding, height: number, n: RoofNeon, tubes: Item[], halos: Item[], sources: number[]): void {
  const glow: [number, number, number, number] = [ROOF_TUBE_GLOW, n.chase ? NEON_ANIM.chase : NEON_ANIM.steady, n.flicker ? 1 : 0, 0];
  const top = height + 0.08;
  const rgb = lin(n.colour);
  for (let side = 0 as Side; side < 4; side = (side + 1) as Side) {
    if (!(n.edges & (1 << side))) continue;
    const [ox, oz] = OUTWARD[side];
    const alongX = side === 0 || side === 2;
    const face = side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX;
    const lo = alongX ? b.minX : b.minZ;
    const hi = alongX ? b.maxX : b.maxZ;
    const len = hi - lo + TUBE;
    const ex = alongX ? (lo + hi) / 2 : face + (ox * TUBE) / 2;
    const ez = alongX ? face + (oz * TUBE) / 2 : (lo + hi) / 2;
    tubes.push({ m: box(ex, top, ez, alongX ? len : TUBE, TUBE, alongX ? TUBE : len), rgb, neon: glow, cx: ex, cz: ez });
    const pieces = Math.max(1, Math.round((hi - lo) / HALO_PIECE));
    const step = (hi - lo) / pieces;
    for (let k = 0; k < pieces; k++) {
      const at = lo + step * (k + 0.5);
      const hx = alongX ? at : face;
      const hz = alongX ? face : at;
      halos.push({ m: flat(hx, top + 0.1, hz, alongX ? step * 1.4 : 3, alongX ? 3 : step * 1.4), rgb: lin(n.colour, 0.2), cx: hx, cz: hz });
      // The wet-road reflections mirror the tube where it is drawn (the port's walls can stand taller than the map's).
      sources.push(hx, hz, height, step, ...rgb);
    }
  }
  if (n.corners) {
    const corners: Array<[number, number, number, number]> = [
      [0, 1, b.maxX, b.minZ],
      [1, 2, b.maxX, b.maxZ],
      [2, 3, b.minX, b.maxZ],
      [3, 0, b.minX, b.minZ],
    ];
    const from = AWNING_HEIGHT + 0.6;
    for (const [s1, s2, x, z] of corners) {
      if (!(n.edges & (1 << s1)) || !(n.edges & (1 << s2)) || height - from < 2) continue;
      const dx = x === b.maxX ? TUBE / 2 : -TUBE / 2;
      const dz = z === b.maxZ ? TUBE / 2 : -TUBE / 2;
      tubes.push({ m: box(x + dx, from, z + dz, TUBE, height - from, TUBE), rgb, neon: glow, cx: x, cz: z });
      halos.push({ m: flat(x + dx * 8, 0.095, z + dz * 8, 3.2, 3.2), rgb: lin(n.colour, 0.25), cx: x, cz: z });
    }
  }
  if (n.sign) {
    const s = n.sign;
    const alongX = s.side === 0 || s.side === 2;
    const mid = (s.from + s.to) / 2;
    const width = s.to - s.from;
    const inset = 0.35;
    const bx = alongX ? mid : s.side === 1 ? b.maxX - inset : b.minX + inset;
    const bz = alongX ? (s.side === 0 ? b.minZ + inset : b.maxZ - inset) : mid;
    const angle = s.side === 0 || s.side === 1 ? SIGN_LEAN : -SIGN_LEAN;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(alongX ? 1 : 0, 0, alongX ? 0 : 1), angle);
    const tall = s.painted ? BILLBOARD_HEIGHT : SIGN_HEIGHT;
    const sign = new THREE.Matrix4().compose(new THREE.Vector3(bx, height, bz), q, new THREE.Vector3(alongX ? width : 0.12, tall, alongX ? 0.12 : width));
    tubes.push({ m: sign, rgb: lin(s.colour), neon: [ROOF_SIGN_GLOW, s.anim, n.flicker ? 1 : 0, s.painted ? 1 : 0], cx: bx, cz: bz });
    const reach = Math.sin(SIGN_LEAN) * tall;
    const gx = alongX ? mid : s.side === 1 ? b.maxX - inset - reach / 2 : b.minX + inset + reach / 2;
    const gz = alongX ? (s.side === 0 ? b.minZ + inset + reach / 2 : b.maxZ - inset - reach / 2) : mid;
    halos.push({ m: flat(gx, height + 0.1, gz, alongX ? width + 3 : 4.5, alongX ? 4.5 : width + 3), rgb: lin(s.colour, 0.28), cx: gx, cz: gz });
    sources.push(alongX ? mid : s.side === 1 ? b.maxX : b.minX, alongX ? (s.side === 0 ? b.minZ : b.maxZ) : mid, height + 0.7, width, ...lin(s.colour));
  }
}

export { hexRgb };
