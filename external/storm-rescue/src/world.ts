/** Skarv: land, woods, village, lighthouse, rocks and buoys, and the sea and sky they stand in. */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { TerrainSystem } from 'fresnel-engine';
import {
  buildBiomeSystem, buildBiomeTextureLibrary, buildWind, CloudSheet, FoamField, GameSky, seaFoamTexture, StormSea, type BiomeLayout, type BiomeSystem, type GamePipeline, type SeaLamp, type StormSeaProExtension,
} from 'fresnel-engine/webgpu';
import {
  applyBreakerFoam, applyShorePhysics, DEFAULT_FFT_HIGH_CASCADES, DEFAULT_FFT_ULTRA_CASCADES, FftWaveCascades, shadeWaterOptics, WATER_TYPES,
} from 'fresnel-engine/experimental';
import type { ShoreSprayEmitter, SprayBarrier } from 'fresnel-engine/experimental';
import { assemble, createCoastalGlass, glassMaterial, glowMaterial, instanced, paintMaterial, placeMatrix, uTime, uWet, type Kit, type Skins } from './kit';
import * as L from './layout';
import { lightCone } from './lights';
import { grade } from './look';
import type { Tier } from './tiers';
import { gust, WIND, WIND_ANGLE } from './wind';

const random = (seed: number): (() => number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const smooth = THREE.MathUtils.smoothstep;

/** One turn of the lighthouse, seconds. */
export const BEAM_SECONDS = 11;

export interface WorldMood {
  sea: number;
  rain: number;
  hour: number;
  lightning: number;
}

/** How the story opens. */
const EVENING: Readonly<WorldMood> = { sea: 0.16, rain: 0, hour: 17.15, lightning: 0 };

export interface Lamp {
  position: THREE.Vector3;
  color: THREE.Color;
  level: () => number;
  /** Its share on the water (default 1). A signal is seen from miles off and lights very little round it. */
  onWater?: number;
}

export class World {
  readonly sky: GameSky;
  /** The phone's clouds (null where the sky has its own). */
  readonly sheet: CloudSheet | null;
  readonly sea: StormSea;
  readonly fft: FftWaveCascades | null;
  readonly waterProActive: boolean;
  readonly nextEnabled: boolean;
  /** Opt-in `?squall=1` traveling visual wind gust (off by default). */
  readonly squallEnabled: boolean;
  readonly spray: ShoreSprayEmitter | null;
  readonly foam: FoamField;
  readonly terrain: TerrainSystem;
  readonly skins: Skins;
  /** Unweathered hull/engine paint for the maintained lifeboat (no moss creeping onto outboard motors!). */
  readonly boatPaint: THREE.Material;
  /** Lamp levels: the village's windows, the village's extra lanterns, buoys and harbour lights, the big light. */
  readonly village = uniform(0);
  readonly lanternLevel = uniform(0);
  readonly buoyLevel = uniform(1);
  readonly lensLevel = uniform(1);
  /** Exposure without lightning flash boost (used by HDR headroom transport). */
  exposureNoFlash = 1;
  /** The lighthouse beam's heading, and whether it burns. */
  beamYaw = 0;
  lampOn = true;
  lightLevel = 1;
  /** Now, eased toward the story's mood. */
  readonly now: WorldMood = { ...EVENING };
  readonly wreck = new THREE.Group();
  /** Where the trawler sits before the sea takes her, and how far gone she is. */
  wreckGone = 0;
  private wreckLeaving = false;
  private readonly wreckHome = new THREE.Vector3();
  private readonly buoys: { spot: (typeof L.BUOYS)[number]; index: number; meshes: THREE.InstancedMesh[] }[] = [];
  private readonly moored: { spot: (typeof L.MOORED)[number]; index: number; meshes: THREE.InstancedMesh[] }[] = [];
  private readonly lens = new THREE.Group();
  private readonly glassUniforms: { uSunDir: { value: THREE.Vector3 }; uTime: { value: number } }[] = [];
  private lensGlassMat: THREE.Material | null = null;
  private readonly beam: THREE.Mesh;
  private readonly uBeam = uniform(0);
  private readonly trees: BiomeSystem;
  private readonly wind = buildWind();
  private readonly lamps: SeaLamp[] = [];
  private readonly lampOrder: Lamp[] = [];
  /** Every lamp that shines on the water, for its reflection and its halo. Others may add theirs. */
  readonly lampSpots: Lamp[] = [];
  private readonly lightTop: THREE.Vector3;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  private readonly hazeColor = new THREE.Color();
  private readonly seaFog = new THREE.Color();
  private treesWait = 0;

  /** Built in steps, so the loading bar moves and the page answers in between: `step` hears how far it is. */
  static async create(
    scene: THREE.Scene,
    pipeline: GamePipeline,
    kit: Kit,
    tier: Tier,
    step: (fraction: number) => Promise<void>,
  ): Promise<World> {
    const sky = new GameSky(scene, pipeline, {
      hour: EVENING.hour, clouds: tier.clouds, cloudCoverage: 0.42, shadowMapSize: tier.shadowMap, shadowHalfSpan: tier.shadowSpan,
      envSource: 'atmosphere', latitude: 58, date: '2026-10-24', moonScale: 1.6,
      lightning: { rate: 0, groundAt: (x, z) => Math.max(0, L.heightAt(x, z)), seed: 5 },
    });
    sky.nightLightFloor = 0.42;
    // One ray for 2×2 pixels: with 4×4 the clouds low over the horizon break into squares.
    if (sky.cloudSystem) sky.cloudSystem.quality.block = 2;
    let sheet: CloudSheet | null = null;
    if (!tier.clouds) {
      sheet = new CloudSheet();
      scene.add(sheet.mesh);
      pipeline.hideFromPrePass(sheet.mesh);
    }
    await step(0.28);

    const q = new URLSearchParams(location.search);
    const nextEnabled = q.get('next') === '1';
    const squallEnabled = q.get('squall') === '1';
    const isGpu = Boolean((pipeline.renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend);
    const usePro = (tier.name === 'high' || tier.name === 'ultra') && isGpu && q.get('waterPro') !== '0';
    const terrain = new TerrainSystem(scene, {
      size: L.MAP_SIZE, segments: tier.terrainSegments, waterLevel: 0, heightAt: L.heightAt, rockAt: L.rockAt, floor: -5, snowLine: null, swash: !usePro,
      palette: { bed: 0x3c4640, shore: 0x6e685c, grass: 0x4c5a33, meadow: 0x6a6a3c, rock: 0x57554f },
    });
    await step(0.5);

    const foam = new FoamField({ span: 170, resolution: tier.foam });
    const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.seaDepthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE, ...(usePro ? { coastResolution: 512, collarAt: L.surfAt } : { coastResolution: 420 }) });
    if (q.get('benchGpu') === '1' && isGpu) {
      try { (pipeline.renderer as unknown as { trackTimestamp?: boolean }).trackTimestamp = true; } catch { /* noop */ }
    }
    let fft: FftWaveCascades | null = null;
    let proExt: StormSeaProExtension | undefined;
    if (usePro) {
      fft = new FftWaveCascades({
        cascades: tier.name === 'ultra' ? DEFAULT_FFT_ULTRA_CASCADES : DEFAULT_FFT_HIGH_CASCADES,
        windAngle: WIND_ANGLE,
        seed: 2026,
        chop: 1.0,
      });
      const fftNodes = fft.buildShaderNodes();
      const foamTex = seaFoamTexture();
      const rad = (WIND_ANGLE * Math.PI) / 180;
      const wx = Math.cos(rad), wz = Math.sin(rad);
      const uCausticGain = uniform(WATER_TYPES.harbour.causticGain);
      proExt = {
        replaceRipples: true,
        vertexOffset: (worldXZ, cellSize, _depth, damp) => {
          const d = fftNodes.sampleDisp(worldXZ, cellSize, damp);
          // Clamp vertical FFT chop to ±2.5 cm so boats stay within 3 cm of StormSea's shared CPU/GPU surface.
          return { x: d.offset.x, y: d.offset.y.clamp(-0.025, 0.025), z: d.offset.z };
        },
        fragmentSurface: (ctx) => {
          const f = fftNodes.sampleSlopeAndFoam(ctx.world.xz, ctx.eyeDist, ctx.V.y, ctx.damp);
          ctx.slope.addAssign(f.slope);
          ctx.foam.addAssign(f.foam);
          ctx.roughVar.addAssign(f.varAdd);
          ctx.pinch.addAssign(f.pinch);
          applyShorePhysics({
            coastTex: ctx.coastTex, coastUv: ctx.coastUv, coastInside: ctx.coastInside, coastSize: ctx.coastSize,
            world: ctx.world, depth: ctx.depth, open: ctx.open, time: ctx.time, state: ctx.state,
            slope: ctx.slope, pinch: ctx.pinch, breakerOut: ctx.breaker, shoreNormalOut: ctx.shoreNormal, wetFadeOut: ctx.wetFade,
          });
          applyBreakerFoam({
            foamTex, worldXZ: ctx.world.xz, time: ctx.time, state: ctx.state, open: ctx.open, windDirX: wx, windDirZ: wz, foamOut: ctx.foam,
          });
          // Exposure trim for Storm Rescue's lifted daylight agxGradeNode so storm foam doesn't blow out.
          ctx.foam.mulAssign(0.80);
          // In a gale the rocks and the breakwater stand in white water (`L.surfAt`, in the coast map).
          ctx.foam.addAssign(ctx.coastTex.sample(ctx.coastUv).level(0).b.mul(ctx.coastInside).mul(ctx.state.smoothstep(0.3, 0.9)).mul(0.6));
        },
        waterBody: (ctx) => shadeWaterOptics({
          world: ctx.world, Nn: ctx.Nn, V: ctx.V, L: ctx.L, depth: ctx.depth, ndl: ctx.ndl, ambient: ctx.ambient,
          sunColor: ctx.sunColor, deep: ctx.deep, scatter: ctx.scatter, bottom: ctx.bottom, lift: ctx.lift, churn: ctx.churn, time: ctx.time,
          causticGainNode: uCausticGain,
        }),
      };
    }
    scene.add(sea.createMesh({ ...tier.sea, foam, radius: 1500, pro: proExt }));
    await step(0.75);

    let spray: ShoreSprayEmitter | null = null;
    if (nextEnabled) {
      const { ShoreSprayEmitter: SprayCtor } = await import('fresnel-engine/experimental');
      const barriers = stormSprayBarriers();
      spray = new SprayCtor(barriers, tier.name === 'phone' ? 80 : 160);
      const tmpS = { height: 0, normal: new THREE.Vector3(), foam: 0 };
      spray.setWaveSampler((x, z) => sea.sample(x, z, tmpS).height, 0);
      scene.add(spray.mesh);
    }
    const world = new World(scene, pipeline, kit, tier, { sky, sheet, terrain, foam, sea, fft, waterProActive: usePro, nextEnabled, squallEnabled, spray });
    await step(1);
    return world;
  }

  private constructor(
    readonly scene: THREE.Scene,
    readonly pipeline: GamePipeline,
    kit: Kit,
    private readonly tier: Tier,
    parts: { sky: GameSky; sheet: CloudSheet | null; terrain: TerrainSystem; foam: FoamField; sea: StormSea; fft: FftWaveCascades | null; waterProActive: boolean; nextEnabled: boolean; squallEnabled: boolean; spray: ShoreSprayEmitter | null },
  ) {
    this.sky = parts.sky;
    this.sheet = parts.sheet;
    this.terrain = parts.terrain;
    this.foam = parts.foam;
    this.sea = parts.sea;
    this.fft = parts.fft;
    this.waterProActive = parts.waterProActive;
    this.nextEnabled = parts.nextEnabled;
    this.squallEnabled = parts.squallEnabled;
    this.spray = parts.spray;

    const paint = paintMaterial(tier.name === 'phone' ? 'phone' : tier.engine, true);
    this.boatPaint = paintMaterial(tier.name === 'phone' ? 'phone' : tier.engine, false);
    let glass: THREE.Material;
    if (tier.name === 'high' || tier.name === 'ultra') {
      const pane = createCoastalGlass('clear_soda', 1.35);
      const lensCrystal = createCoastalGlass('crystal_prism', 2.1);
      this.glassUniforms.push(pane.uniforms, lensCrystal.uniforms);
      glass = pane.material;
      this.lensGlassMat = lensCrystal.material;
    } else {
      glass = glassMaterial();
    }
    this.skins = { paint, glass, glow: glowMaterial(this.village) };
    // The trees bend the way the sea runs and the gulls are carried.
    this.wind.setDirection?.(WIND.x, WIND.z);
    this.buildVillage(kit, paint, glass);
    this.lightTop = this.buildLighthouse(kit, paint, glass);
    this.beam = lightCone(430, 0.7, 11, new THREE.Color(1, 0.9, 0.68), this.uBeam);
    this.beam.position.copy(this.lightTop);
    scene.add(this.beam);
    this.buildSeaMarks(kit, paint, glass);
    this.buildWreck(kit, paint, glass);
    this.trees = this.plant();
    pipeline.hideFromPrePass(this.beam);
  }

  /** The harbour, the houses and the walls, then the rocks: merged, in patches the camera can leave out. */
  private buildVillage(kit: Kit, paint: THREE.Material, glass: THREE.Material): void {
    const spots: { name: string; matrix: THREE.Matrix4 }[] = [];
    for (const c of L.COTTAGES) spots.push({ name: c.kind, matrix: placeMatrix(c.x, L.heightAt(c.x, c.z) + 0.1, c.z, c.yaw) });
    // Front gardens: a fence each side of the gate, laid to the slope.
    for (const c of L.COTTAGES) {
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
      const at = (along: number, out: number): THREE.Vector3 => {
        const x = c.x + k * along + s * out, z = c.z - s * along + k * out;
        return new THREE.Vector3(x, L.heightAt(x, z), z);
      };
      for (const [a, b, out] of [[-4.9, -1.3, 7.6], [1.3, 4.9, 7.6]]) {
        const from = at(a, out), to = at(b, out), run = to.clone().sub(from);
        if (Math.abs(run.y) > 1) continue;
        const x = run.clone().normalize(), z = new THREE.Vector3(s, 0, k);
        spots.push({ name: 'fence', matrix: new THREE.Matrix4().makeBasis(x, new THREE.Vector3(0, 1, 0), z).setPosition(from.add(to).multiplyScalar(0.5)) });
      }
    }
    spots.push({ name: 'station', matrix: placeMatrix(L.STATION.x, L.STATION.y ?? 0, L.STATION.z, L.STATION.yaw) });
    for (let z = L.JETTY.z0 + 9; z < L.JETTY.z1; z += 6) spots.push({ name: 'jetty', matrix: placeMatrix(L.JETTY.x, L.JETTY.deck, z) });
    for (const l of L.LANDINGS) spots.push({ name: 'landing', matrix: placeMatrix(l.x, L.JETTY.deck, l.z, (-l.side * Math.PI) / 2) });
    spots.push({ name: 'gangway', matrix: placeMatrix(L.GANGWAY.x, L.QUAY.y, (L.GANGWAY.z0 + L.GANGWAY.z1) / 2) });
    for (let x = L.QUAY.x0 + 3; x < L.QUAY.x1; x += 6) spots.push({ name: 'quay', matrix: placeMatrix(x, L.QUAY.y, L.QUAY.z) });
    for (const arm of L.BREAKWATERS) {
      const out = Math.sign(arm[0].x);
      for (let i = 0; i < arm.length - 1; i++) {
        const a = arm[i], b = arm[i + 1], dx = b.x - a.x, dz = b.z - a.z;
        const n = Math.ceil(Math.hypot(dx, dz) / 6);
        // The parapet is on the model's +x side; the sea is outside.
        const yaw = Math.atan2(dx, dz) + (out > 0 ? 0 : Math.PI);
        for (let k = 0; k < n; k++) spots.push({ name: 'pier', matrix: placeMatrix(a.x + (dx * (k + 0.5)) / n, L.PIER_TOP, a.z + (dz * (k + 0.5)) / n, yaw) });
        if (i) spots.push({ name: 'pier_turn', matrix: placeMatrix(a.x, L.PIER_TOP, a.z) });
      }
    }
    for (const [x, z, yaw] of [[31, 194, 0.3], [6, 134, 1.2], [58, 134, 2.7], [-54, 133, 0.4]]) {
      const y = z > 146 ? L.JETTY.deck + 0.05 : L.heightAt(x, z);
      spots.push({ name: 'harbour_clutter', matrix: placeMatrix(x, y, z, yaw, x === 31 ? 0.62 : 1) });
    }
    // Walls and paving throw no shadow worth drawing them twice for.
    const flat = (s: { name: string }): boolean => /^(quay|pier|pier_turn|gangway)$/.test(s.name);
    for (const patch of kit.patches(spots.filter((s) => !flat(s)), 130)) this.scene.add(assemble(patch, this.skins, 'village'));
    for (const patch of kit.patches(spots.filter(flat), 130)) this.scene.add(assemble(patch, this.skins, 'harbour-walls', false));

    // Street lamps and the harbour lights keep burning when a house goes to bed; the lanterns come out for one night.
    const lampSpots = L.LAMPS.map((l) => ({ name: 'lamp_post', matrix: placeMatrix(l.x, l.y ?? L.heightAt(l.x, l.z), l.z, l.yaw) }));
    this.scene.add(assemble(kit.merge(lampSpots), { paint, glass, glow: glowMaterial(this.buoyLevel) }, 'street-lamps'));
    const warm = new THREE.Color(1, 0.62, 0.28);
    for (const l of L.LAMPS) {
      const y = (l.y ?? L.heightAt(l.x, l.z)) + 3.5;
      this.lampSpots.push({ position: new THREE.Vector3(l.x + Math.sin(l.yaw) * 0.5, y, l.z + Math.cos(l.yaw) * 0.5), color: warm, level: () => 1.1 });
    }
    for (const p of L.PIERHEADS) {
      this.lampSpots.push({ position: new THREE.Vector3(p.x, L.PIER_TOP + 3.86, p.z), color: p.red ? new THREE.Color(1, 0.08, 0.04) : new THREE.Color(0.06, 1, 0.25), level: () => (Math.sin(uTime.value * 1.9) > -0.2 ? 2.2 : 0.15), onWater: 0.4 });
    }
    this.scene.add(assemble(kit.merge(L.PIERHEADS.map((p) => ({ name: 'pier_head', matrix: placeMatrix(p.x, L.PIER_TOP, p.z) }))), { paint, glass, glow: glowMaterial(this.buoyLevel) }, 'pierheads'));
    const pier: { name: string; matrix: THREE.Matrix4 }[] = [];
    // The breakwaters' armour stone.
    const rnd = random(12), stone = this.tier.name === 'phone' ? 'stone' : 'rock';
    for (const arm of L.BREAKWATERS) {
      for (let i = 0; i < arm.length - 1; i++) {
        const a = arm[i], b = arm[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const nx = (b.z - a.z) / len, nz = -(b.x - a.x) / len;
        const step = this.tier.name === 'phone' ? 3.4 : 2.1;
        for (let d = 0; d < len; d += step) {
          for (const side of [-1, 1]) {
            const o = side * (3.4 + rnd() * 5.2);
            const x = a.x + ((b.x - a.x) * d) / len + nx * o + (rnd() - 0.5) * 2;
            const z = a.z + ((b.z - a.z) * d) / len + nz * o + (rnd() - 0.5) * 2;
            pier.push({ name: `${stone}_${'abc'[Math.floor(rnd() * 3)]}`, matrix: placeMatrix(x, Math.max(-0.5, L.heightAt(x, z) * 0.75) + rnd() * 0.5, z, rnd() * 6.3, 0.95 + rnd() * 1.0) });
          }
        }
      }
    }
    // Loose rock along every shore, thickest where it is steep.
    let placed = 0;
    for (let tries = 0; tries < 9000 && placed < (this.tier.name === 'phone' ? 90 : 210); tries++) {
      const x = (rnd() - 0.5) * 1120, z = (rnd() - 0.5) * 1080;
      const h = L.heightAt(x, z);
      if (h < -1.2 || h > 2.4 || (Math.abs(x) < 104 && z > 128 && z < 275)) continue;
      pier.push({ name: `${stone}_${'abc'[Math.floor(rnd() * 3)]}`, matrix: placeMatrix(x, h - 0.2, z, rnd() * 6.3, 1.2 + rnd() * 2.4) });
      placed++;
    }
    for (const patch of kit.patches(pier, 240)) this.scene.add(assemble(patch, this.skins, 'shore-rock'));
    for (const patch of kit.patches(L.STACKS.map((s) => ({ name: s.kind, matrix: placeMatrix(s.x, 0, s.z, s.yaw, s.scale) })), 300)) this.scene.add(assemble(patch, this.skins, 'stacks'));
  }

  private buildLighthouse(kit: Kit, paint: THREE.Material, glass: THREE.Material): THREE.Vector3 {
    const { x, z, yaw } = L.LIGHTHOUSE;
    const y = L.heightAt(x, z) + 0.4;
    const tower = assemble(kit.merge([
      { name: 'lighthouse', matrix: placeMatrix(x, y, z, yaw) },
      { name: 'jetty', matrix: placeMatrix(L.LIGHT_LANDING.x + 2, 1.5, L.LIGHT_LANDING.z + 11) },
      { name: 'jetty', matrix: placeMatrix(L.LIGHT_LANDING.x + 2, 1.5, L.LIGHT_LANDING.z + 17) },
    ]), { paint, glass, glow: this.skins.glow }, 'lighthouse');
    this.scene.add(tower);
    const lens = assemble(kit.get('lighthouse_lens'), { paint, glass: this.lensGlassMat ?? glass, glow: glowMaterial(this.lensLevel) }, 'lens', false);
    this.lens.add(lens);
    this.lens.position.set(x, y + L.LENS_Y, z);
    this.scene.add(this.lens);
    return this.lens.position;
  }

  private buildSeaMarks(kit: Kit, paint: THREE.Material, glass: THREE.Material): void {
    const add = <T extends { kind: string }>(spots: readonly T[], skins: Skins, out: { spot: T; index: number; meshes: THREE.InstancedMesh[] }[], prefix: string): void => {
      for (const kind of new Set(spots.map((s) => s.kind))) {
        const mine = spots.filter((s) => s.kind === kind);
        const meshes = instanced(kit.get(kind), skins, mine.length, `${prefix}-${kind}`);
        for (const mesh of meshes) this.scene.add(mesh);
        mine.forEach((spot, index) => out.push({ spot, index, meshes }));
      }
    };
    add(L.BUOYS, { paint, glass, glow: glowMaterial(this.buoyLevel, 3.1) }, this.buoys, 'buoy');
    add(L.MOORED, { paint, glass, glow: this.skins.glow }, this.moored, 'moored');
  }

  private buildWreck(kit: Kit, paint: THREE.Material, glass: THREE.Material): void {
    const hull = assemble(kit.get('trawler'), { paint, glass, glow: this.skins.glow }, 'trawler');
    this.wreck.add(hull);
    this.wreckHome.set(L.TRAWLER.x, 0.9, L.TRAWLER.z);
    this.wreck.rotation.order = 'YXZ';
    this.scene.add(this.wreck);
  }

  private plant(): BiomeSystem {
    const rnd = random(77);
    const layout: BiomeLayout = { trees: [], sagebrush: [], tropical: [], agave: [], boulders: [] };
    const clear = (x: number, z: number): boolean => L.COTTAGES.every((c) => Math.hypot(c.x - x, c.z - z) > 11) && Math.hypot(L.STATION.x - x, L.STATION.z - z) > 24 && Math.hypot(L.LIGHTHOUSE.x - x, L.LIGHTHOUSE.z - z) > 42;
    for (let tries = 0; tries < 60000 && layout.trees.length < this.tier.trees; tries++) {
      // Most of the wood on the island, a few on the bigger islets.
      const isle = rnd() < 0.13 ? L.ISLES[rnd() < 0.5 ? 3 : 4] : null;
      const x = isle ? isle.x + (rnd() - 0.5) * isle.rx * 1.5 : (rnd() - 0.5) * 500;
      const z = isle ? isle.z + (rnd() - 0.5) * isle.rz * 1.5 : -150 + rnd() * 270;
      const h = L.heightAt(x, z);
      if (h < (isle ? 5.2 : 6.2) || h > 56 || !clear(x, z)) continue;
      const hE = L.heightAt(x + 3, z), hW = L.heightAt(x - 3, z), hS = L.heightAt(x, z + 3), hN = L.heightAt(x, z - 3);
      const hMin = Math.min(h, hE, hW, hS, hN);
      if (hMin < (isle ? 3.8 : 4.5)) continue;
      const slope = Math.hypot(hE - hW, hS - hN) / 6;
      if (slope > (isle ? 0.58 : 0.76)) continue;
      // Coherent coastal pine groves framing the village and ridge instead of speckled thinning.
      const patch = Math.sin(x * 0.024 + 1.2) * Math.cos(z * 0.03) + Math.sin((x + z) * 0.012);
      if (patch < -0.35 - (isle ? 0.65 : 0)) continue;
      const scale = 0.78 + rnd() * 0.44;
      layout.trees.push({
        x, y: h - 0.35 - Math.max(0, slope - 0.15) * 0.75, z, rotY: rnd() * 6.3, scaleXZ: scale, scaleY: scale * (0.86 + rnd() * 0.28), species: rnd() < 0.02 ? 'snag' : 'pine', leanX: WIND.x * 0.04, leanZ: WIND.z * 0.04, seed: rnd(),
      });
    }
    for (let tries = 0; tries < 8000 && layout.boulders.length < this.tier.boulders; tries++) {
      const x = (rnd() - 0.5) * 480, z = -160 + rnd() * 280;
      const h = L.heightAt(x, z);
      if (h < 7 || !clear(x, z)) continue;
      layout.boulders.push({ x, y: h - 0.4, z, scale: 0.9 + rnd() * 2.4, scaleY: 0.6 + rnd() * 0.5, rotY: rnd() * 6.3 });
    }
    const system = buildBiomeSystem(layout, this.wind, buildBiomeTextureLibrary(this.tier.bark, this.tier.leaf), this.pipeline.renderer);
    system.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && this.tier.name === 'phone') o.castShadow = false;
    });
    this.scene.add(system.group);
    return system;
  }

  sinkWreck(): void {
    this.wreckLeaving = true;
  }
  /** Put the trawler back on the rock (or take her away). */
  setWreck(gone: boolean): void {
    this.wreckLeaving = gone;
    this.wreckGone = gone ? 1 : 0;
  }

  /** True when the beam points at (x, z) to within a few degrees. */
  beamOn(x: number, z: number): boolean {
    if (this.lightLevel < 0.5) return false;
    const bearing = Math.atan2(x - this.lightTop.x, z - this.lightTop.z);
    const off = Math.atan2(Math.sin(bearing - this.beamYaw), Math.cos(bearing - this.beamYaw));
    return Math.abs(off) < 0.055;
  }

  get wetness(): number {
    return uWet.value;
  }

  /** One fixed step: the weather eases toward `mood`, the lamp turns, the wreck settles. */
  simulate(dt: number, mood: WorldMood): void {
    this.ease(mood, 1 - Math.exp(-dt * 0.055));
    // The lamp takes a second or two to strike, and dies at once.
    this.lightLevel += ((this.lampOn ? 1 : 0) - this.lightLevel) * (1 - Math.exp(-dt * (this.lampOn ? 0.9 : 9)));
    this.beamYaw = (this.beamYaw + (dt * Math.PI * 2) / BEAM_SECONDS) % (Math.PI * 2);
    if (this.wreckLeaving && this.wreckGone < 1) this.wreckGone = Math.min(1, this.wreckGone + dt / 26);
  }

  /** Go straight to a mood: a cut, not a change of weather. */
  jump(mood: WorldMood): void {
    this.ease(mood, 1);
  }

  private ease(mood: WorldMood, k: number): void {
    const n = this.now;
    n.sea += (mood.sea - n.sea) * k;
    n.rain += (mood.rain - n.rain) * k;
    n.hour += (mood.hour - n.hour) * k;
    n.lightning = mood.lightning;
    uWet.value += (Math.min(1, n.rain * 1.6) - uWet.value) * Math.min(1, k * 2);
    this.sea.state = n.sea;
  }

  /** 0 by day … 1 when the lamps are lit. */
  get dusk(): number {
    const h = this.now.hour;
    return h < 12 ? smooth(6.5 - h, 0, 0.6) : smooth(h, 17.1, 18.1);
  }

  /** Visual squall gust `[0..1]` at `(x, z)`; always `0` when `?squall=1` is off. */
  gustAt(x: number, z: number): number {
    return this.squallEnabled ? gust(uTime.value, x, z, this.now.sea) : 0;
  }

  /** Draw this moment: everything that floats, the sky's light on the sea, the trees near enough to matter. */
  present(dt: number, camera: THREE.PerspectiveCamera, boatPos?: { x: number; z: number }): void {
    const n = this.now, s = this.sky, dusk = this.dusk;
    uTime.value += dt;
    this.terrain.setWetness(uWet.value);
    if (!this.waterProActive) this.terrain.setShoreSwash(uTime.value, 0.65 + n.sea * 0.65);
    const storm = smooth(n.sea, 0.3, 1) * smooth(n.rain, 0.15, 1);
    s.hour = n.hour;
    s.rain = n.rain;
    s.wind = 0.35 + n.sea * 1.35;
    s.cloudCoverage = 0.38 + Math.min(0.6, n.sea * 0.65);
    s.nightLightFloor = 0.42 - storm * 0.28;
    s.hemiIntensity = 1 - storm * 0.48 * dusk;
    s.lightning.auto = false;
    s.lightning.rate = n.lightning;
    s.update(camera.position, dt);
    s.fogMul *= 1 + storm * 0.35;
    // The eye opens up as the sky darkens.
    const sky = s.skyHorizon;
    const open = 1 / (1 + 1.1 * (sky.r * 0.2126 + sky.g * 0.7152 + sky.b * 0.0722));
    // Hold heavy storm nights genuinely dark so lights, flares, and whitecaps stand out against the gale.
    const dark = dusk * Math.max(storm, Math.min(1, n.rain) * 0.82);
    const expNoFlash = open * (1 - (this.sheet ? 0.46 : 0.6) * dark);
    this.exposureNoFlash = expNoFlash;
    grade.setExposure(expNoFlash);
    // Match sea, far fog, and lower storm sky to a dark slate haze so near waves stay vivid and far silhouettes stay darker than mist.
    const haze = smooth(n.sea, 0.25, 1) * (0.28 + 0.72 * Math.min(1, n.rain * 1.15));
    s.fogNightFloor = 0.04 + 0.11 * haze;
    s.horizonHaze = haze * 0.86;
    const k = 1 - 0.56 * dusk * haze;
    this.hazeColor.setRGB(
      (sky.r / (1 + sky.r)) * 0.40 * k + 0.014 * storm * dusk,
      (sky.g / (1 + sky.g)) * 0.44 * k + 0.021 * storm * dusk,
      (sky.b / (1 + sky.b)) * 0.50 * k + 0.036 * storm * dusk,
    );
    s.horizonHazeColor = this.hazeColor;
    this.village.value = dusk;
    this.buoyLevel.value = 0.25 + 0.75 * dusk;

    const light = { sunDir: s.lightDir, sunColor: this.keyLight(), horizon: s.skyHorizon, zenith: s.skyZenith };
    for (const gu of this.glassUniforms) {
      gu.uSunDir.value.copy(s.lightDir);
      gu.uTime.value = uTime.value;
    }
    this.sea.setLighting(light);
    // From the sky's own horizon to the mist, little by little: the weather must not switch.
    this.sea.setFog(this.seaFog.copy(s.skyHorizon).lerp(this.hazeColor, smooth(haze, 0, 0.3)));
    if (this.sheet) {
      this.sheet.coverage = s.cloudCoverage * 1.08;
      this.sheet.setLighting(light);
      const blow = 5 + n.sea * 16;
      this.sheet.update(dt, camera.position, WIND.x * blow, WIND.z * blow, s.lightning.flash);
    }
    this.sea.setRain(n.rain);
    this.sea.update(0, camera.position);
    if (this.fft) this.fft.update(this.pipeline.renderer, this.sea.time, this.sea.state);
    if (this.spray) {
      this.spray.setLight(light.sunColor, light.horizon);
      this.spray.update(dt, this.sea.time, this.sea.state);
    }
    this.foam.update(dt, camera.position.x, camera.position.z);

    this.lens.rotation.y = this.beamYaw;
    this.lensLevel.value = this.lightLevel;
    this.beam.rotation.y = this.beamYaw;
    this.beam.visible = this.lightLevel > 0.02 && dusk > 0.02;
    this.uBeam.value = this.lightLevel * dusk * (0.14 + n.rain * 0.12);
    this.v.set(Math.sin(this.beamYaw), -0.075, Math.cos(this.beamYaw));
    this.sea.setSpot(1, this.lightLevel > 0.02 ? { position: this.lightTop, direction: this.v, color: BEAM_COLOR, intensity: this.lightLevel * dusk * 3.4, angle: 7, range: 300 } : null);

    this.floatThings();
    this.poseWreck();
    this.lightWater(camera.position, dusk);

    this.treesWait -= dt;
    const gx = boatPos ? boatPos.x : camera.position.x;
    const gz = boatPos ? boatPos.z : camera.position.z;
    const treeWind = (0.7 + n.sea * 1.6) * (1 + this.gustAt(gx, gz) * 0.9);
    this.wind.update(dt, uTime.value, treeWind, camera, NO_BOAT);
    if (this.treesWait <= 0) {
      this.treesWait = 0.12;
      this.trees.update(camera, { season: 'Autumn', sunDir: s.lightDir, sunColor: s.sunColor, windAnim: true, snow: 0, wetness: uWet.value, sssStrength: 0.7, gameBudget: true, lodBias: this.tier.name === 'phone' ? 0.7 : 1.3 });
    }
  }

  private readonly key = new THREE.Color();
  private keyLight(): THREE.Color {
    const sun = this.sky.sun;
    return this.key.copy(sun.color).multiplyScalar(sun.intensity * 0.32);
  }

  private floatThings(): void {
    const set = (x: number, z: number, yaw: number, lift: number, follow: number, index: number, meshes: THREE.InstancedMesh[]): void => {
      const s = this.sea.sample(x, z, this.sample);
      this.q.setFromAxisAngle(this.up, yaw);
      this.v.copy(this.up).lerp(s.normal, follow).normalize();
      this.q2.setFromUnitVectors(this.up, this.v);
      this.q.premultiply(this.q2);
      this.m.compose(this.v.set(x, s.height + lift, z), this.q, this.one);
      for (const mesh of meshes) {
        mesh.setMatrixAt(index, this.m);
        mesh.instanceMatrix.needsUpdate = true;
      }
    };
    for (const b of this.buoys) {
      const sway = Math.sin(uTime.value * 0.7 + b.spot.x);
      set(b.spot.x + sway * 0.8, b.spot.z + Math.cos(uTime.value * 0.5 + b.spot.z) * 0.8, b.spot.yaw + sway * 0.4, 0.1, 1.6, b.index, b.meshes);
    }
    for (const b of this.moored) set(b.spot.x, b.spot.z, b.spot.yaw + Math.sin(uTime.value * 0.4 + b.spot.z) * 0.05, 0, 0.9, b.index, b.meshes);
  }

  private poseWreck(): void {
    const g = this.wreckGone;
    const surge = this.sea.sample(L.TRAWLER.x, L.TRAWLER.z + 8, this.sample).height;
    const grind = Math.sin(uTime.value * 0.9) * 0.012;
    // Always move the wreck transform even once gone so any attached rig/sail sinks cleanly with it.
    this.wreck.position.set(this.wreckHome.x + g * 9, this.wreckHome.y + surge * 0.16 - g * g * 11, this.wreckHome.z + g * 14);
    this.wreck.rotation.set(-0.13 + surge * 0.015 - g * 0.55, L.TRAWLER.yaw, 0.3 + surge * 0.03 + grind + g * 0.5);
    this.wreck.visible = g < 1;
  }

  /** The nearest lamps get a reflection; there are only a few to go round. */
  private lightWater(eye: THREE.Vector3, dusk: number): void {
    this.lamps.length = 0;
    if (dusk > 0.02) {
      this.lampOrder.length = 0;
      for (const l of this.lampSpots) if (l.level() > 0.02) this.lampOrder.push(l);
      this.lampOrder.sort((a, b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye));
      for (const l of this.lampOrder.slice(0, this.tier.sea.lamps)) this.lamps.push({ position: l.position, color: l.color, intensity: Math.min(1.7, l.level()) * (l.onWater ?? 1) * dusk * 2.2 });
    }
    this.sea.setLamps(this.lamps);
  }

  get lightAt(): THREE.Vector3 {
    return this.lightTop;
  }
}

/**
 * Seaward spray barriers placed in open surging water right in front of the outer breakwater rock face (`14 m`)
 * and on the windward wet apron of the outer sea stacks (`1.45 * r`).
 */
export function stormSprayBarriers(): SprayBarrier[] {
  const barriers: SprayBarrier[] = [];
  for (const arm of L.BREAKWATERS) {
    const outSign = Math.sign(arm[0].x) || 1;
    for (let i = 0; i < arm.length - 1; i++) {
      const a = arm[i], b = arm[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (dz / len) * outSign, nz = (-dx / len) * outSign;
      const steps = Math.max(1, Math.round(len / 18));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        barriers.push({ x: a.x + dx * t + nx * 14.0, z: a.z + dz * t + nz * 14.0, nx, nz, height: 0.5, width: 12 });
      }
    }
  }
  for (const s of L.STACKS.slice(0, 6)) {
    barriers.push({ x: s.x + WIND.x * s.r * 1.45, z: s.z + WIND.z * s.r * 1.45, nx: WIND.x, nz: WIND.z, height: 0.45, width: s.r * 1.2 });
  }
  return barriers;
}

const NO_BOAT = new THREE.Vector4();
const BEAM_COLOR = new THREE.Color(1, 0.86, 0.6);
