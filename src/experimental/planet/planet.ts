/**
 * A whole planet to stand on, fly over and look back at: land and sea from one height function (`shape.ts`), air that is
 * right from inside and outside (`air.ts`), clouds, stars and towns. The page gives the camera's place in doubles and the
 * sun; everything is drawn relative to the camera, so nothing trembles at eye height.
 */
import * as THREE from 'three/webgpu';
import { dot, Fn, max, mix, renderOutput, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import type { Steps } from '../../core/steps';
import { AirNodes, airTables, type AirTables } from './air';
import { cloudVolume, PlanetClouds, type CloudSettings } from './clouds';
import { smoothEdges } from './edges';
import { PlanetGlow } from './glow';
import { SquarePicker } from './quadtree';
import { heightAt, PLANET_RADIUS, smooth } from './shape';
import { read } from './read';
import { PlanetSky } from './sky';
import { PlanetSurface } from './surface';
import { PlanetStanding, type Growths, type StandingBudget } from './standing';
import { GroundPictures } from './tiles';
import { PlanetView } from './view';
import { PlanetWaves } from './water';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface PlanetBudget {
  /** Quads a side of a square, squares at most, and how many of its sides away one is swapped for a wider one. */
  grid: number;
  squares: number;
  spread: number;
  /** Texels a side of a ground picture, and pictures a side of the atlas. */
  texels: number;
  across: number;
  /** Ground pictures drawn in a frame, at most. */
  pictures: number;
  /** Steps through the air for a corner of the ground, and for the sky's picture. */
  airSteps: number;
  skySteps: number;
  /** Faintest star drawn, and a star's radius in pixels. */
  stars: number;
  /** Samples a pixel; with 1 the last pass smooths the edges instead, which costs far less. */
  samples: number;
  clouds: CloudSettings;
  standing: StandingBudget;
}

/** What each tier is given. */
export function planetFor(tier: QualityTier): PlanetBudget {
  const small = tier === 'phone' || tier === 'low';
  if (small) return { grid: 14, squares: 500, spread: 4.8, texels: 88, across: 23, pictures: 2, airSteps: 6, skySteps: 20, stars: 5.2, samples: 1, clouds: { steps: 20, scale: 0.5, weather: 2048, looks: 1 }, standing: { trees: 420, reach: 520, near: 36, close: 10, last: 95, stones: 60, tufts: 420, meadow: 17, blades: 18, houses: 700, town: 900, shadow: 512, cells: 48 } };
  const ultra = tier === 'ultra';
  return { grid: 20, squares: 560, spread: ultra ? 8 : 6.5, texels: ultra ? 152 : 124, across: 24, pictures: ultra ? 6 : 4, airSteps: 6, skySteps: 28, stars: 6.6, samples: 1, clouds: { steps: ultra ? 40 : 32, scale: 0.5, weather: ultra ? 4096 : 3072, looks: ultra ? 3 : 2 }, standing: { trees: 1500, reach: 950, near: 62, close: 40, last: 170, stones: 160, tufts: 1400, meadow: 30, blades: 40, houses: 2400, town: 1700, shadow: 1024, cells: 150 } };
}

export interface PlanetFrame {
  /** Where the camera stands: a unit direction from the planet's middle, and metres above the sea. */
  place: THREE.Vector3;
  altitude: number;
  /** Where the sun stands (unit). */
  sun: THREE.Vector3;
  /** Metres above the sea of the ground under the camera; worked out when left out. */
  ground?: number;
  /** What the picture's brightness is multiplied by; `Planet.brightness` when left out. */
  exposure?: number;
  dt: number;
}

export class Planet {
  readonly scene = new THREE.Scene();
  readonly view = new PlanetView();
  readonly picker: SquarePicker;
  readonly pictures: GroundPictures;
  readonly surface: PlanetSurface;
  readonly sky: PlanetSky;
  readonly air: AirNodes;
  readonly clouds: PlanetClouds;
  readonly waves = new PlanetWaves();
  readonly standing: PlanetStanding;
  /** The camera's picture before tone mapping: light, and how far away in km. */
  readonly target: THREE.RenderTarget;
  private readonly eye = { x: 0, y: 1, z: 0, altitude: 2, ground: 0 };
  private readonly glow: PlanetGlow;
  private readonly out: THREE.QuadMesh;
  /** A pixel of the picture. */
  private readonly texel: N = uniform(new THREE.Vector2(1, 1));
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private readonly lightA = new Float64Array(3);
  private readonly lightB = new Float64Array(3);
  private frame = 1;
  /** Metres: the planet's radius. */
  readonly radius = PLANET_RADIUS;

  constructor(readonly budget: PlanetBudget, readonly tables: AirTables, volume: THREE.Data3DTexture, growths: Growths, webgl: boolean) {
    this.view.webgl = webgl;
    this.air = new AirNodes(tables);
    this.picker = new SquarePicker(budget.spread, budget.squares);
    this.pictures = new GroundPictures(budget.texels, budget.across);
    this.target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: budget.samples, generateMipmaps: false });
    this.target.texture.name = 'planet: picture';
    this.clouds = new PlanetClouds(this.view, this.air, volume, budget.clouds, this.target.texture);
    this.sky = new PlanetSky(this.view, this.air, { steps: budget.skySteps, stars: budget.stars, size: 1.6 });
    const shade = (rel: N, unit: N): N => this.clouds.shade(rel, unit);
    this.standing = new PlanetStanding(budget.standing, { view: this.view, air: this.air, shade }, growths);
    this.surface = new PlanetSurface(budget.grid, budget.squares, { sunMap: this.standing.sunMap, view: this.view, air: this.air, pictures: this.pictures, sky: this.sky.target.texture, clouds: this.clouds.target.texture, waves: this.waves, shade, steps: budget.airSteps });
    this.view.spread.value = budget.spread;
    this.scene.add(this.standing.group, this.surface.mesh, this.sky.dome, this.sky.stars);
    this.scene.matrixWorldAutoUpdate = false;
    this.glow = new PlanetGlow((st) => {
      const c = read(this.clouds.target.texture, st);
      return (max(read(this.target.texture, st).rgb, 0) as N).mul(c.w).add(c.rgb).mul(this.view.exposure);
    });
    const m = new THREE.NodeMaterial();
    m.name = 'planet: to the screen';
    m.depthTest = m.depthWrite = false;
    m.fragmentNode = Fn(() => {
      const st = uv(), c: N = budget.samples > 1 ? texture(this.target.texture, st) : smoothEdges(this.target.texture, st, this.texel, this.view.exposure), all: N = this.clouds.over(c, this.target.texture, st);
      const lit: N = (max(all, 0) as N).mul(this.view.exposure).add(this.glow.at(st).mul(0.09)).toVar(), grey: N = dot(lit, vec3(0.2126, 0.7152, 0.0722));
      const shown: N = renderOutput(vec4(max(mix(vec3(grey), lit, 1.2) as N, 0) as N, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace);
      // AgX is flat by design: some of its contrast given back.
      const s = shown.rgb.mul(shown.rgb).mul(shown.rgb.mul(-2).add(3));
      return vec4(mix(shown.rgb, s, 0.36) as N, 1);
    })();
    this.out = new THREE.QuadMesh(m);
  }

  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.texel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
    this.clouds.setSize(width, height);
    this.glow.setSize(width, height);
  }

  /** Works out what is to be drawn. The camera stands at the origin and only turns; `f` says where that is. With `all`
   * nothing is put off to later frames: for behind a loading screen, and for stills. */
  update(camera: THREE.PerspectiveCamera, f: PlanetFrame, all = false): void {
    const { eye, picker, view } = this;
    this.frame++;
    eye.x = f.place.x;
    eye.y = f.place.y;
    eye.z = f.place.z;
    eye.altitude = f.altitude;
    eye.ground = f.ground ?? Math.max(0, heightAt(eye.x, eye.y, eye.z));
    view.set(eye, f.altitude, eye.ground, f.sun);
    view.time.value = (view.time.value + f.dt) % 3600;
    view.exposure.value = f.exposure ?? this.brightness(f.place, f.altitude, f.sun);
    this.air.night.value = 0.075 / view.exposure.value;
    view.haze.value = 0.9 - 0.52 * smooth(1200, 16_000, f.altitude);
    // Lamps are to be seen beside a lit half of the planet, too.
    view.lamps.value = 2.1 / view.exposure.value;
    view.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.target.height);
    camera.position.set(0, 0, 0);
    camera.updateMatrixWorld();
    view.look(camera);
    this.clouds.place(eye.x, eye.y, eye.z, f.altitude, f.dt);
    this.waves.set(eye.x, eye.y, eye.z, view.time.value);
    // Low down most of the ground is seen edge on: there the squares may be swapped a little sooner.
    view.spread.value = picker.spread = 4.8 + (this.budget.spread - 4.8) * smooth(200, 8000, f.altitude - eye.ground);
    const e = this.matrix.multiplyMatrices(camera.projectionMatrix, this.turn.copy(camera.matrixWorld).invert()).elements, p = picker.planes;
    for (let i = 0; i < 4; i++) {
      const row = i >> 1, sign = i & 1 ? 1 : -1, x = e[3] + sign * e[row], y = e[7] + sign * e[4 + row], z = e[11] + sign * e[8 + row], l = 1 / Math.hypot(x, y, z);
      p[i * 4] = x * l;
      p[i * 4 + 1] = y * l;
      p[i * 4 + 2] = z * l;
    }
    picker.measures = all ? 1e6 : this.budget.grid > 16 ? 14 : 8;
    picker.pick(eye, this.frame);
    this.pictures.wish(picker, this.frame, f.dt);
  }

  /** How far to open the eye: by the light under the camera low down, by that of the whole lit side far out. */
  brightness(place: THREE.Vector3, altitude: number, sun: THREE.Vector3): number {
    const up = place.dot(sun), a = this.lightA, b = this.lightB;
    this.tables.sun(0, up, a);
    this.tables.sky(up, b);
    const light = 0.2 * ((a[1] * Math.max(up, 0.03)) / Math.PI + b[1]), near = Math.min(42, 1.33 / Math.max(1e-5, light) ** 0.393), k = smooth(5, 6.6, Math.log10(Math.max(altitude, 1)));
    return Math.exp(Math.log(near) * (1 - k) + Math.log(6.8) * k);
  }

  /** Draws the ground pictures still missing (all of them with `all`, behind a loading screen), then the planet. */
  render(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, all = false): void {
    const { pictures, picker, eye } = this, target = renderer.getRenderTarget(), space = renderer.outputColorSpace, tone = renderer.toneMapping, clear = renderer.autoClear;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = true;
    if (pictures.bare(picker.roots)) pictures.drawFirst(renderer, picker.roots, this.frame);
    // More of them while many are missing, as on a dive.
    const { pictures: few } = this.budget;
    pictures.draw(renderer, all ? 1e4 : few + Math.min(few * 4, pictures.waiting >> 3), this.frame, all);
    this.surface.fill(picker, eye.x, eye.y, eye.z);
    this.standing.update(this.view.up.value, eye.altitude, eye.altitude - eye.ground, picker.planes, picker.roots, all);
    this.sky.draw(renderer);
    this.standing.draw(renderer);
    this.clouds.drawWeather(renderer);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    this.clouds.draw(renderer);
    this.glow.draw(renderer);
    renderer.setRenderTarget(target);
    this.out.render(renderer);
    renderer.toneMapping = tone;
    renderer.outputColorSpace = space;
    renderer.autoClear = clear;
    if (this.frame % 256 === 0) picker.prune(this.frame - 600, (s) => pictures.forget(s));
  }

  /** Frames so far. */
  get frames(): number {
    return this.frame;
  }
  /** What the last frame drew. */
  get stats(): { squares: number; ground: number; standing: number; triangles: number; waiting: number; pictures: number } {
    const ground = this.surface.triangles, standing = this.standing.triangles;
    return { squares: this.picker.count, ground, standing, triangles: ground + standing, waiting: this.pictures.waiting, pictures: this.pictures.drawn };
  }

  /**
   * Compiles all there is behind a loading screen, also what is not in view yet, and draws it once: nothing is
   * compiled afterwards. Needed again with a new renderer.
   */
  async warm(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, frame: PlanetFrame): Promise<void> {
    this.standing.showAll = true;
    const before = renderer.getRenderTarget();
    this.update(camera, frame);
    this.standing.update(this.view.up.value, frame.altitude, 0, this.picker.planes, this.picker.roots);
    this.sky.draw(renderer);
    renderer.setRenderTarget(this.target);
    try {
      await renderer.compileAsync(this.scene, camera);
    } finally {
      renderer.setRenderTarget(before);
    }
    this.render(renderer, camera, true);
    this.standing.showAll = false;
  }
  /** After a lost device: what was drawn into pictures is gone, and has to be drawn again. */
  forget(): void {
    this.pictures.forgetAll();
    this.clouds.forget();
  }

  dispose(): void {
    this.standing.dispose();
    this.surface.dispose();
    this.pictures.dispose();
    this.sky.dispose();
    this.clouds.dispose();
    this.glow.dispose();
    this.tables.through.dispose();
    this.tables.glow.dispose();
    this.target.dispose();
    (this.out.material as THREE.Material).dispose();
  }
}

/** Makes a planet, a few milliseconds a piece. */
export function* planetSteps(budget: PlanetBudget, webgl: boolean): Steps<Planet> {
  const tables = yield* airTables();
  const volume = yield* cloudVolume();
  return new Planet(budget, tables, volume, yield* PlanetStanding.steps(budget.grid > 16, budget.standing.blades), webgl);
}
