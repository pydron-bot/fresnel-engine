/** What strong lights do to the eye: the low sun, the lighthouse as it comes round, searchlight, harbour lamps, distress flares. */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { FLARES, LensFlares, type FlareKind, type FlareLight } from 'fresnel-engine';
import type { GamePipeline } from 'fresnel-engine/webgpu';
import type { Boat } from './boat';
import { grade } from './look';
import type { Tier } from './tiers';
import type { Lamp, World } from './world';

export const GLARE = {
  /** Skarv light: nothing, nothing, then all of it for the moment it looks at you. */
  lighthouse: { ...FLARES.spotlight, size: 0.62, glow: 0.5, core: 12, rays: 0.15, streak: 0.12, streakLength: 0.5, ghosts: 3, half: 900, reach: 3000, beam: [1.5, 15], radius: 1, clear: 3.2, above: [50, 75], edge: 0.15 },
  searchlight: { ...FLARES.spotlight, half: 90, reach: 500, beam: [5, 26], radius: 0.16, clear: 0.9 },
  /** Red, high up under its parachute, and everybody's to see. */
  distress: { ...FLARES.lamp, size: 0.3, glow: 0.3, core: 7, rays: 0.09, half: 320, reach: 1600, radius: 0.5, clear: 1, above: [180, 180], edge: 0.1 },
  lamp: { ...FLARES.lamp, size: 0.085, half: 26, reach: 150, clear: 0.9 },
  sun: FLARES.sun,
} as const satisfies Record<string, FlareKind>;

/** How strongly the lighthouse shines at `eye`: by the angle on the chart alone, for its beam is a tall one. */
export function beamAt(beamYaw: number, dx: number, dz: number): number {
  const far = Math.hypot(dx, dz);
  return far < 1 ? 0 : (Math.sin(beamYaw) * dx + Math.cos(beamYaw) * dz) / far;
}

export class Glare {
  readonly lens: LensFlares;
  /** `?flares=0`: none. */
  private readonly share = Math.max(0, Number(new URLSearchParams(globalThis.location?.search ?? '').get('flares') ?? 1) || 0);
  private readonly uEye = uniform(new THREE.Vector3());
  private readonly eye = new THREE.Vector3();
  private readonly light: FlareLight = { key: null, kind: GLARE.lamp, x: 0, y: 0, z: 0, far: false, dx: 0, dy: 0, dz: 1, level: 0, r: 1, g: 1, b: 1 };

  constructor(pipeline: GamePipeline, world: World, tier: Tier) {
    const { sheet, sky } = world, { cloudSystem } = sky;
    this.lens = new LensFlares({
      tier: tier.engine,
      sky: sheet ? (to) => sheet.cover(to).oneMinus() : cloudSystem ? () => cloudSystem.sunVisibilityAt(this.uEye) : null,
    });
    pipeline.setLateLayer(this.lens);
  }

  /** Once a frame, when everything is where it will be drawn. `calm`: the player asked for less motion. */
  update(dt: number, camera: THREE.PerspectiveCamera, world: World, boat: Boat, calm: boolean): void {
    const { lens, eye } = this, { dusk, now, sky } = world;
    camera.getWorldPosition(eye);
    this.uEye.value.copy(eye);
    lens.begin();
    lens.strength = this.share;
    lens.exposure = grade.u0.value.x;
    lens.air = Math.min(1, now.rain);
    lens.calm = calm;

    const { sunDir, sunColor } = sky;
    const up = THREE.MathUtils.smoothstep(sunDir.y, -0.03, 0.03) * (1 - THREE.MathUtils.smoothstep(Math.max(now.rain, (now.sea - 0.3) * 1.4), 0.05, 0.6));
    this.offer('sun', GLARE.sun, sunDir.x, sunDir.y, sunDir.z, up, 0.4 + 0.6 * sunColor.r, 0.4 + 0.6 * sunColor.g, 0.4 + 0.6 * sunColor.b, true);

    const top = world.lightAt, dx = eye.x - top.x, dy = eye.y - top.y, dz = eye.z - top.z, far = Math.hypot(dx, dz) || 1, all = Math.hypot(far, dy);
    const l = this.light;
    l.dx = (Math.sin(world.beamYaw) * far) / all;
    l.dy = dy / all;
    l.dz = (Math.cos(world.beamYaw) * far) / all;
    this.offer('light', GLARE.lighthouse, top.x, top.y, top.z, world.lightLevel * (0.2 + 0.8 * dusk), 1, 0.88, 0.66);

    const s = boat.searchlight;
    l.dx = s.dir.x;
    l.dy = s.dir.y;
    l.dz = s.dir.z;
    this.offer('searchlight', GLARE.searchlight, s.at.x, s.at.y, s.at.z, s.on, 1, 0.96, 0.86);
    for (const lamp of world.lampSpots) this.lamp(lamp, dusk);
    lens.update(dt, camera);
  }

  private lamp(lamp: Lamp, dusk: number): void {
    const level = lamp.level(), p = lamp.position, c = lamp.color;
    // (A distress flare burns seven times as bright as a lamp: `Effects.flare`.)
    if (level > 3) this.offer(lamp, GLARE.distress, p.x, p.y, p.z, (level / 7) * Math.max(dusk, 0.4), c.r, c.g, c.b);
    else if (dusk > 0.05) this.offer(lamp, GLARE.lamp, p.x, p.y, p.z, Math.min(1, level) * dusk, c.r, c.g, c.b);
  }

  private offer(key: unknown, kind: FlareKind, x: number, y: number, z: number, level: number, r: number, g: number, b: number, far = false): void {
    Object.assign(this.light, { key, kind, x, y, z, level, r, g, b, far });
    if (level > 0.01) this.lens.offer(this.light);
  }
}
