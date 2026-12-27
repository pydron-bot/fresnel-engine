/**
 * A whole planet to stand on, fly over and look back at: land and sea from one height function (`shape.ts`), air that is
 * right from inside and outside (`air.ts`), clouds, stars and towns. The page gives the camera's place in doubles and the
 * sun; everything is drawn relative to the camera, so nothing trembles at eye height.
 */
import * as THREE from 'three/webgpu';
import { dot, Fn, max, mix, renderOutput, texture, uv, vec3, vec4 } from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import { allAtOnce, type Steps } from '../../core/steps';
import { AirNodes, airTables, type AirTables } from './air';
import { cloudVolume, PlanetClouds, type CloudSettings } from './clouds';
import { SquarePicker } from './quadtree';
import { heightAt, smooth } from './shape';
import { PlanetSky } from './sky';
import { PlanetSurface } from './surface';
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
  samples: number;
  clouds: CloudSettings;
}

/** What each tier is given. */
export function planetFor(tier: QualityTier): PlanetBudget {
  const small = tier === 'phone' || tier === 'low';
  if (small) return { grid: 24, squares: 160, spread: 5.6, texels: 112, across: 14, pictures: 2, airSteps: 7, skySteps: 20, stars: 5.2, samples: 4, clouds: { steps: 22, scale: 0.5, weather: 1536, looks: 1 } };
  const ultra = tier === 'ultra';
  return { grid: 32, squares: 400, spread: ultra ? 8 : 6.5, texels: ultra ? 160 : 136, across: ultra ? 22 : 21, pictures: ultra ? 6 : 4, airSteps: 10, skySteps: 32, stars: 6.6, samples: 4, clouds: { steps: ultra ? 48 : 36, scale: 0.5, weather: 2048, looks: ultra ? 3 : 2 } };
}

export interface PlanetFrame {
  /** Where the camera stands: a unit direction from the planet's middle, and metres above the sea. */
  place: THREE.Vector3;
  altitude: number;
  /** Where the sun stands (unit). */
  sun: THREE.Vector3;
  /** Metres above the sea of the ground under the camera; worked out when left out. */
  ground?: number;
  /** What the picture's brightness is multiplied by. */
  exposure: number;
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
  /** The camera's picture before tone mapping: light, and how far away in km. */
  readonly target: THREE.RenderTarget;
  private readonly eye = { x: 0, y: 1, z: 0, altitude: 2, ground: 0 };
  private readonly out: THREE.QuadMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Matrix4();
  private frame = 1;

  constructor(readonly budget: PlanetBudget, readonly tables: AirTables, volume: THREE.Data3DTexture, webgl: boolean) {
    this.view.webgl = webgl;
    this.air = new AirNodes(tables);
    this.picker = new SquarePicker(budget.spread, budget.squares);
    this.pictures = new GroundPictures(budget.texels, budget.across);
    this.target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: budget.samples, generateMipmaps: false });
    this.target.texture.name = 'planet: picture';
    this.clouds = new PlanetClouds(this.view, this.air, volume, budget.clouds, this.target.texture);
    this.sky = new PlanetSky(this.view, this.air, { steps: budget.skySteps, stars: budget.stars, size: 1.6 });
    this.surface = new PlanetSurface(budget.grid, budget.squares, { view: this.view, air: this.air, pictures: this.pictures, sky: this.sky.target.texture, clouds: this.clouds.target.texture, waves: this.waves, shade: (rel, unit) => this.clouds.shade(rel, unit), steps: budget.airSteps });
    this.view.spread.value = budget.spread;
    this.scene.add(this.surface.mesh, this.sky.dome, this.sky.stars);
    this.scene.matrixWorldAutoUpdate = false;
    const m = new THREE.NodeMaterial();
    m.name = 'planet: to the screen';
    m.depthTest = m.depthWrite = false;
    m.fragmentNode = Fn(() => {
      const st = uv(), c: N = texture(this.target.texture, st), all: N = this.clouds.over(c, this.target.texture, st);
      const lit: N = (max(all, 0) as N).mul(this.view.exposure).toVar(), grey: N = dot(lit, vec3(0.2126, 0.7152, 0.0722));
      const shown: N = renderOutput(vec4(max(mix(vec3(grey), lit, 1.22) as N, 0) as N, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace);
      // AgX is flat by design: some of its contrast given back.
      const s = shown.rgb.mul(shown.rgb).mul(shown.rgb.mul(-2).add(3));
      return vec4(mix(shown.rgb, s, 0.5) as N, 1);
    })();
    this.out = new THREE.QuadMesh(m);
  }

  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.clouds.setSize(width, height);
  }

  /** Works out what is to be drawn. The camera stands at the origin and only turns; `f` says where that is. */
  update(camera: THREE.PerspectiveCamera, f: PlanetFrame): void {
    const { eye, picker, view } = this;
    this.frame++;
    eye.x = f.place.x;
    eye.y = f.place.y;
    eye.z = f.place.z;
    eye.altitude = f.altitude;
    eye.ground = f.ground ?? Math.max(0, heightAt(eye.x, eye.y, eye.z));
    view.set(eye, f.altitude, eye.ground, f.sun);
    view.time.value = (view.time.value + f.dt) % 3600;
    view.exposure.value = f.exposure;
    view.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.target.height);
    camera.position.set(0, 0, 0);
    camera.updateMatrixWorld();
    view.look(camera);
    this.clouds.place(eye.x, eye.y, eye.z);
    this.waves.set(eye.x, eye.y, eye.z, view.time.value);
    // Low down most of the ground is seen edge on: there the squares may be swapped a little sooner.
    view.spread.value = picker.spread = 5.6 + (this.budget.spread - 5.6) * smooth(200, 8000, f.altitude - eye.ground);
    const e = this.matrix.multiplyMatrices(camera.projectionMatrix, this.turn.copy(camera.matrixWorld).invert()).elements, p = picker.planes;
    for (let i = 0; i < 4; i++) {
      const row = i >> 1, sign = i & 1 ? 1 : -1, x = e[3] + sign * e[row], y = e[7] + sign * e[4 + row], z = e[11] + sign * e[8 + row], l = 1 / Math.hypot(x, y, z);
      p[i * 4] = x * l;
      p[i * 4 + 1] = y * l;
      p[i * 4 + 2] = z * l;
    }
    picker.pick(eye, this.frame);
    this.pictures.wish(picker, this.frame, f.dt);
  }

  /** Draws the ground pictures still missing (all of them with `all`, behind a loading screen), then the planet. */
  render(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, all = false): void {
    const { pictures, picker, eye } = this, target = renderer.getRenderTarget(), space = renderer.outputColorSpace, tone = renderer.toneMapping, clear = renderer.autoClear;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = true;
    if (picker.roots.some((r) => r.slot < 0)) pictures.drawFirst(renderer, picker.roots, this.frame);
    pictures.draw(renderer, all ? 1e4 : this.budget.pictures, this.frame, all);
    this.surface.fill(picker, eye.x, eye.y, eye.z);
    this.sky.draw(renderer);
    this.clouds.drawWeather(renderer);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    this.clouds.draw(renderer);
    renderer.setRenderTarget(target);
    this.out.render(renderer);
    renderer.toneMapping = tone;
    renderer.outputColorSpace = space;
    renderer.autoClear = clear;
    if (this.frame % 256 === 0) picker.prune(this.frame - 600, (s) => pictures.forget(s));
  }

  dispose(): void {
    this.surface.dispose();
    this.pictures.dispose();
    this.sky.dispose();
    this.clouds.dispose();
    this.target.dispose();
    (this.out.material as THREE.Material).dispose();
  }
}

/** Makes a planet, a few milliseconds a piece. */
export function* planetSteps(budget: PlanetBudget, webgl: boolean): Steps<Planet> {
  const tables = yield* airTables();
  return new Planet(budget, tables, yield* cloudVolume(), webgl);
}
export const makePlanet = (budget: PlanetBudget, webgl: boolean): Planet => allAtOnce(planetSteps(budget, webgl));
