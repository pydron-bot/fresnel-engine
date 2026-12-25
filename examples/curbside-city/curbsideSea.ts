/**
 * Curbside's Storm Rescue sea (`examples/curbside-city/curbsideSea.ts`):
 *
 * One `StormSea` per coastal or flat-lake map (Low Key, Palmera, the City's harbour, Port Sterling, Test Lake),
 * replacing the flat sea plane, `CrestOcean`, and the shore's painted waves while keeping Curbside's turquoise day
 * palette, deep moonlit night sea, and linear sky horizon seam. Mountain relief maps (Northridge, Northpass) keep
 * their sloping `mountainWater` rivers and lakes; `CrestOcean` is removed everywhere.
 *
 * Exposes a `SeaField` (`seaField.ts`) backed directly by the live `StormSea`, so boats (`feat/curbside-boats`),
 * swimmers, cars, bullets, and debris share the exact surface and `FoamField` the picture shows.
 */
import * as THREE from 'three/webgpu';
import { StormSea, type SeaLamp, type SeaLighting, type SeaSample } from '../../src/webgpu/water/stormSea';
import type { FoamField } from '../../src/webgpu/water/foamField';
import type { QualityTier } from '../../src/index';
import { liftOf, type CityMapFile, type WorldLift } from '../../src/kits/urban/index';
import { coastDistance, sandDistance, type IslandField } from './island/islandField';
import type { RoadGraph } from './island/roadGraph';
import { islandBounds } from './island/islandGround';
import { seaHorizon } from './island/ubTsl';
import { placeFor } from './places/index';
import { coastalSea, type SeaField } from './seaField';

export interface CurbsideSeaMeshSpec {
  readonly radius: number;
  readonly around: number;
  readonly rings: number;
  readonly detail: boolean;
  readonly lamps: number;
  readonly coastRes: number;
}

/** Single-draw ring-grid sizing per tier (phone ~9.9k tris, stays inside 165 draws / 310k tris budget). */
export const CURBSIDE_SEA_TIERS: Readonly<Record<QualityTier, CurbsideSeaMeshSpec>> = {
  phone: { radius: 460, around: 104, rings: 48, detail: false, lamps: 4, coastRes: 256 },
  low: { radius: 720, around: 136, rings: 60, detail: true, lamps: 6, coastRes: 256 },
  medium: { radius: 1050, around: 168, rings: 72, detail: true, lamps: 6, coastRes: 320 },
  high: { radius: 1450, around: 216, rings: 92, detail: true, lamps: 8, coastRes: 384 },
  ultra: { radius: 1550, around: 240, rings: 104, detail: true, lamps: 8, coastRes: 384 },
};

/** Maps whose water uses `StormSea` (excludes lifted mountain rivers/lakes on Northridge and Northpass). */
export function usesStormSea(mapId: string, map: Pick<CityMapFile, 'terrain'>): boolean {
  if (placeFor(mapId).ground.relief) return false;
  if (map.terrain && !map.terrain.sea) return false;
  return true;
}

/** Fixed pier pilings & bridge piles so `StormSea`'s waterline collar clings to them at zero draw cost. */
interface WaterCollar {
  x: number;
  z: number;
  r: number;
}

export function planWaterCollars(
  map: Pick<CityMapFile, 'piers' | 'props'>,
  graph: RoadGraph,
  field: IslandField,
): WaterCollar[] {
  const collars: WaterCollar[] = [];
  for (const p of (map.piers ?? []) as readonly { x: number; z: number; rot: number; length: number; width: number }[]) {
    const sx = Math.sin(p.rot), cz = Math.cos(p.rot);
    const rx = cz, rz = -sx;
    const hw = Math.max(0.8, p.width * 0.5 - 0.3);
    const steps = Math.max(2, Math.round(p.length / 10));
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * p.length;
      const px = p.x + sx * d, pz = p.z + cz * d;
      for (const side of [-1, 1]) {
        const cx = px + rx * hw * side, czp = pz + rz * hw * side;
        if (coastDistance(field, cx, czp) < 0.2) collars.push({ x: cx, z: czp, r: 1.6 });
      }
    }
  }
  const pt = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.length < 18) continue;
    const count = Math.max(1, Math.floor(E.length / 22));
    for (let i = 1; i <= count; i++) {
      graph.centre(e, (i / (count + 1)) * E.length, pt);
      if (coastDistance(field, pt.x, pt.z) >= -1) continue;
      const off = E.width * 0.5 + 0.6;
      for (const side of [-1, 1]) {
        const cx = pt.x - pt.tz * off * side, czp = pt.z + pt.tx * off * side;
        if (coastDistance(field, cx, czp) < 0) collars.push({ x: cx, z: czp, r: 2.0 });
      }
    }
  }
  for (const prop of (map.props ?? []) as readonly { kind?: string; x: number; z: number }[]) {
    if (prop.kind && /rock|boulder|pile|stack/i.test(prop.kind) && coastDistance(field, prop.x, prop.z) < 0.5) {
      collars.push({ x: prop.x, z: prop.z, r: 1.9 });
    }
  }
  return collars;
}

/** Spatial grid around water collars for O(1) depth baking across 256²–384² coast cells. */
function collarLookup(collars: readonly WaterCollar[]): ((x: number, z: number, baseDepth: number) => number) | null {
  if (collars.length === 0) return null;
  const cell = 16;
  const buckets = new Map<string, WaterCollar[]>();
  const keyOf = (cx: number, cz: number) => `${cx},${cz}`;
  for (const c of collars) {
    const pad = c.r + 3.0;
    const x0 = Math.floor((c.x - pad) / cell), x1 = Math.floor((c.x + pad) / cell);
    const z0 = Math.floor((c.z - pad) / cell), z1 = Math.floor((c.z + pad) / cell);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = keyOf(cx, cz);
        let list = buckets.get(k);
        if (!list) {
          list = [];
          buckets.set(k, list);
        }
        list.push(c);
      }
    }
  }
  return (x, z, baseDepth) => {
    if (baseDepth <= 0.14) return baseDepth;
    const list = buckets.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return baseDepth;
    let d = baseDepth;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const dist = Math.hypot(x - c.x, z - c.z) - c.r;
      if (dist < 3.0) {
        // Clamp at +0.14 m so `clipLand` never drops a vertex hole under pilings while collar foam clings cleanly.
        d = Math.min(d, Math.max(0.14, dist * 0.65));
      }
    }
    return d;
  };
}

/** Palette of a Curbside sea by day: deep water, crest scatter (turquoise shallows), and seabed colour. */
export function seaPaletteFor(mapId: string): { deep: number; scatter: number; bottom: number; calmBase: number; waveScale: number } {
  const ground = placeFor(mapId).ground;
  const { sea } = ground;
  if (mapId === 'testlake') return { deep: sea.deep, scatter: sea.shallow, bottom: 0x9f8f69, calmBase: 0.03, waveScale: 0.35 };
  if (ground.quay) return { deep: sea.deep, scatter: sea.shallow, bottom: 0x5c5b4f, calmBase: 0.08, waveScale: 0.85 };
  if (mapId === 'lowkey') return { deep: sea.deep, scatter: sea.shallow, bottom: 0xdcc891, calmBase: 0.14, waveScale: 1.0 };
  if (mapId === 'palmera') return { deep: sea.deep, scatter: sea.shallow, bottom: 0xe3d3a1, calmBase: 0.10, waveScale: 0.92 };
  return { deep: sea.deep, scatter: sea.shallow, bottom: 0x9b8a64, calmBase: 0.08, waveScale: 0.9 };
}

export interface CurbsideSeaLamp {
  x: number;
  y: number;
  z: number;
  r?: number;
  g?: number;
  b?: number;
  intensity?: number;
}

export interface CurbsideSeaUpdate {
  dt: number;
  camera: THREE.Vector3;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  night: number;
  rain: number;
  storm: number;
  lightIntensity: number;
  fog: THREE.Fog;
  hasPower?: (x: number, z: number) => boolean;
  extraLamps?: readonly SeaLamp[];
  spot?: {
    position: THREE.Vector3;
    direction: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
    angle: number;
    range: number;
  } | null;
  instantState?: boolean;
}

export interface CurbsideSeaOptions {
  mapId: string;
  map: CityMapFile;
  graph: RoadGraph;
  field: IslandField;
  tier: QualityTier;
  scene: THREE.Scene;
  foam: FoamField | null;
  lamps?: readonly CurbsideSeaLamp[];
}

const NIGHT_DEEP = new THREE.Color(0x02060d);
const LAMP_WARM = new THREE.Color(1.0, 0.72, 0.42);
const LAMP_MAX_DIST2 = 280 * 280;

/**
 * Live Curbside `StormSea` controller and `SeaField` provider.
 * Re-created cleanly on map change; tier switches swap the `FoamField` without recompiling the sea shader.
 */
export class CurbsideSea {
  readonly sea: StormSea;
  readonly mesh: THREE.Mesh;
  readonly field: SeaField;
  readonly lampCap: number;
  private readonly palette: ReturnType<typeof seaPaletteFor>;
  private readonly deepDay = new THREE.Color();
  private readonly scatterDay = new THREE.Color();
  private readonly bottomDay = new THREE.Color();
  private readonly deepNow = new THREE.Color();
  private readonly scatterNow = new THREE.Color();
  private readonly bottomNow = new THREE.Color();
  private readonly sunNow = new THREE.Color();
  private readonly horizonNow = new THREE.Color();
  private readonly zenithNow = new THREE.Color();
  private readonly lighting: SeaLighting;
  private readonly lamps: readonly CurbsideSeaLamp[];
  private readonly activeLamps: SeaLamp[];
  private readonly lampScores: { idx: number; d2: number }[] = [];
  private readonly extraBuffer: SeaLamp[] = [];
  private foamRef: FoamField | null;
  private lampTimer = 0;
  private seaState = 0.08;
  private readonly sampleOut = { depth: 0, shelter: 1 };
  private readonly baseSunDir = new THREE.Vector3(0.4, 0.6, 0.4).normalize();
  private readonly lift: WorldLift | null;

  constructor(opts: CurbsideSeaOptions) {
    const spec = CURBSIDE_SEA_TIERS[opts.tier];
    const bounds = islandBounds(opts.map, opts.graph);
    const maxExtent = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minZ), Math.abs(bounds.maxZ));
    const coastSize = Math.min(2048, Math.max(960, Math.ceil(((maxExtent + 180) * 2) / 64) * 64));
    const shoreAt = (x: number, z: number) => coastDistance(opts.field, x, z);
    const sandAt = (x: number, z: number) => sandDistance(opts.field, x, z);
    const quay = !!placeFor(opts.mapId).ground.quay || !!opts.map.terrain?.sea;
    const baseField = coastalSea({ shoreAt, sandAt, quay, time: () => this.sea.time, chop: placeFor(opts.mapId).ground.sea.chop });
    const collarAt = collarLookup(planWaterCollars(opts.map, opts.graph, opts.field));

    this.palette = seaPaletteFor(opts.mapId);
    this.lift = liftOf(opts.scene);
    this.deepDay.setHex(this.palette.deep);
    this.scatterDay.setHex(this.palette.scatter);
    this.bottomDay.setHex(opts.mapId === 'lowkey' ? 0x6cb7ad : opts.mapId === 'palmera' ? 0x72c2b6 : opts.mapId === 'testlake' ? 0x689082 : placeFor(opts.mapId).ground.quay ? 0x454c46 : 0x5e8c84);
    this.seaState = this.palette.calmBase;
    this.foamRef = opts.foam;
    this.lampCap = spec.lamps;
    this.lamps = opts.lamps ?? [];
    this.activeLamps = Array.from({ length: this.lampCap }, () => ({
      position: new THREE.Vector3(0, -1000, 0),
      color: LAMP_WARM.clone(),
      intensity: 0,
    }));
    this.lighting = {
      sunDir: this.baseSunDir,
      sunColor: this.sunNow,
      horizon: this.horizonNow,
      zenith: this.zenithNow,
    };

    this.sea = new StormSea({
      level: 0,
      windAngle: 32,
      steepness: 0.68,
      waveScale: this.palette.waveScale,
      surfScale: opts.mapId === 'testlake' ? 0.25 : placeFor(opts.mapId).ground.quay ? 0.52 : 0.34,
      clipLand: true,
      coastSize,
      coastResolution: spec.coastRes,
      depthAt: (x, z) => {
        const d = baseField.depthAt(x, z);
        return collarAt ? collarAt(x, z, d) : d;
      },
      shelterAt: (x, z) => (opts.mapId === 'testlake' ? 0.28 : baseField.shelterAt(x, z)),
    });
    this.sea.state = this.seaState;
    this.sea.setColors(this.deepDay, this.scatterDay, this.bottomDay);

    const mesh = this.sea.createMesh({
      radius: spec.radius,
      around: spec.around,
      rings: spec.rings,
      detail: spec.detail,
      lamps: spec.lamps,
      foam: opts.foam,
    });
    mesh.name = 'curbside-storm-sea';
    // After buildings/piers/bridges (0) and paving (0.15), before island-ground (0.2) which discards coast < -0.15.
    mesh.renderOrder = 0.17;
    if (this.sea.material) {
      // Never lift the sea surface onto hills on WorldLift maps (e.g. Palmera): sea stays at true y = 0 - lift.base.
      this.sea.material.userData.unlifted = true;
      // At the exact waterline (y = 0) let island-ground's wet sand/shore rock win without Z-fighting.
      this.sea.material.polygonOffset = true;
      this.sea.material.polygonOffsetFactor = 1;
      this.sea.material.polygonOffsetUnits = 2;
    }
    this.mesh = mesh;
    opts.scene.add(mesh);

    const sea = this.sea;
    this.field = {
      level: sea.level,
      get foam() {
        return opts.foam;
      },
      set foam(f: FoamField | null) {
        opts.foam = f;
      },
      heightAt: (x, z) => sea.heightAt(x, z),
      depthAt: (x, z) => sea.coastAt(x, z, this.sampleOut).depth,
      shelterAt: (x, z) => sea.coastAt(x, z, this.sampleOut).shelter,
      sample: (x, z, out: SeaSample) => sea.sample(x, z, out),
    };
  }

  /** Keep foam connected when `CurbsidePhase6World` rebuilds `WaterWakes` on a tier switch. */
  syncFoam(field: FoamField | null): void {
    if (field === this.foamRef) return;
    this.foamRef = field;
    this.field.foam = field;
    this.sea.setFoam(field);
  }

  /** Stamp a bullet, explosion, or debris splash directly into the sea's live `FoamField`. */
  splash(x: number, z: number, strength = 0.65, radius = 0.9): void {
    if (!this.foamRef) return;
    if (this.field.depthAt(x, z) <= 0.05) return;
    this.foamRef.patch({
      x,
      z,
      radius,
      grow: radius * 1.15,
      life: 1.4,
      strength,
      churn: strength * 0.55,
    });
  }

  /** Advance waves, drive colour/fog/weather/lamps/headlights from the current frame. */
  update(u: CurbsideSeaUpdate): void {
    const night = THREE.MathUtils.clamp(u.night, 0, 1);
    const stormDrive = THREE.MathUtils.clamp(Math.max(u.storm, u.rain * 0.72), 0, 1);
    const targetState = Math.min(1, this.palette.calmBase + stormDrive * (this.palette.waveScale < 0.5 ? 0.35 : 0.86));
    if (u.instantState || u.dt <= 0) this.seaState = targetState;
    else this.seaState += (targetState - this.seaState) * (1 - Math.exp(-u.dt * 0.45));
    this.sea.state = this.seaState;
    this.sea.setRain(u.rain);

    // Curbside turquoise by day, deep moonlit navy by night (no glowing cyan shallows after dark or washed-out noon milk).
    const dayScale = 1 - night;
    this.deepNow.copy(this.deepDay).multiplyScalar(1 + 0.35 * dayScale).lerp(NIGHT_DEEP, night * 0.72);
    this.scatterNow.copy(this.scatterDay).multiplyScalar(1.42 * dayScale + 0.20 * night);
    this.bottomNow.copy(this.bottomDay).multiplyScalar(0.72 * dayScale + 0.22 * night);
    this.sea.setColors(this.deepNow, this.scatterNow, this.bottomNow);
    // Curbside's bright daylight sky/horizon would wash out turquoise water at grazing angles; keep full sky reflection at night.
    this.sea.setSurfaceTone(
      THREE.MathUtils.lerp(0.36, 0.88, night) + stormDrive * 0.16 * dayScale,
      THREE.MathUtils.lerp(0.60, 0.65, night) + stormDrive * 0.16,
    );

    this.baseSunDir.copy(u.sunDir).normalize();
    this.sunNow.copy(u.sunColor).multiplyScalar(Math.min(1.0, u.lightIntensity * (night > 0.5 ? 0.36 : 0.42)));
    this.horizonNow.copy(seaHorizon.away.value).multiplyScalar(THREE.MathUtils.lerp(0.62, 0.92, night));
    this.zenithNow.copy(u.skyZenith).multiplyScalar(THREE.MathUtils.lerp(0.58, 0.92, night));
    this.sea.setLighting(this.lighting);

    // Keep sea locked to exact sea level relative to the player's terrain elevation on WorldLift maps (Palmera).
    this.sea.setLevelOffset(this.lift ? -this.lift.base : 0);

    // Seamless linear horizon match to `islandSky` on every camera far plane (including phone 240–400 m).
    this.sea.setFogRange({
      near: u.fog.near,
      far: u.fog.far,
      away: seaHorizon.away.value,
      toward: seaHorizon.toward.value,
      sunXZ: seaHorizon.sun.value,
    });

    this.sea.setSpot(0, u.spot ?? null);

    if (this.lampCap > 0 && (u.dt <= 0 || (this.lampTimer -= u.dt) <= 0)) {
      this.lampTimer = 0.12;
      this.updateLamps(u.camera, night, u.hasPower, u.extraLamps);
    }

    this.sea.update(u.dt, u.camera);
  }

  private updateLamps(
    cam: THREE.Vector3,
    night: number,
    hasPower?: (x: number, z: number) => boolean,
    extraLamps?: readonly SeaLamp[],
  ): void {
    const out = this.activeLamps;
    let count = 0;
    if (night < 0.04) {
      for (let i = 0; i < out.length; i++) out[i].intensity = 0;
      this.sea.setLamps(out);
      return;
    }
    this.extraBuffer.length = 0;
    if (extraLamps) {
      for (let i = 0; i < extraLamps.length && count < this.lampCap; i++) {
        const l = extraLamps[i];
        if (!l || l.intensity <= 0.01) continue;
        out[count].position.copy(l.position);
        out[count].color.copy(l.color);
        out[count].intensity = l.intensity * night;
        count++;
      }
    }
    if (count < this.lampCap && this.lamps.length > 0) {
      const scores = this.lampScores;
      scores.length = 0;
      for (let i = 0; i < this.lamps.length; i++) {
        const l = this.lamps[i];
        const dx = l.x - cam.x, dz = l.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > LAMP_MAX_DIST2) continue;
        if (hasPower && !hasPower(l.x, l.z)) continue;
        scores.push({ idx: i, d2 });
      }
      scores.sort((a, b) => a.d2 - b.d2);
      for (let s = 0; s < scores.length && count < this.lampCap; s++) {
        const l = this.lamps[scores[s].idx];
        out[count].position.set(l.x, l.y, l.z);
        if (l.r !== undefined && l.g !== undefined && l.b !== undefined) out[count].color.setRGB(l.r, l.g, l.b);
        else out[count].color.copy(LAMP_WARM);
        out[count].intensity = (l.intensity ?? 1.6) * night;
        count++;
      }
    }
    for (let i = count; i < out.length; i++) out[i].intensity = 0;
    this.sea.setLamps(out);
  }

  dispose(): void {
    this.sea.dispose();
  }
}
