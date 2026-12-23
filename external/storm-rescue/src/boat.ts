/** Rescue Seven: the hull in the water, the searchlight, and what the sea does to both. */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { GamePipeline } from 'fresnel-engine/webgpu';
import { assemble, glowMaterial, uTime, type Kit } from './kit';
import { Handling } from './handling';
import { depthAt, type Spot } from './layout';
import { lightCone } from './lights';
import type { World } from './world';

/** Where people sit, in boat space, and which way they face. The first is filled first. */
export const SEATS: readonly { at: THREE.Vector3; yaw: number }[] = [
  { at: new THREE.Vector3(0.86, 0.96, -1.3), yaw: -Math.PI / 2 },
  { at: new THREE.Vector3(-0.86, 0.96, -1.3), yaw: Math.PI / 2 },
  { at: new THREE.Vector3(0.86, 0.96, -2.2), yaw: -Math.PI / 2 },
  { at: new THREE.Vector3(-0.86, 0.96, -2.2), yaw: Math.PI / 2 },
];
const SEARCHLIGHT = new THREE.Vector3(0, 2.72, 0.95);

export class Boat extends Handling {
  readonly root = new THREE.Group();
  private readonly radar: THREE.Group;
  private readonly lampLevel = uniform(1);
  private readonly blueLevel = uniform(1);
  private readonly uCone = uniform(0);
  private readonly cone: THREE.Mesh;
  private readonly light = new THREE.SpotLight(0xfff0d2, 0, 130, 0.19, 0.65, 1.3);
  private readonly lamp = new THREE.Group();
  private readonly from = new THREE.Vector3();
  private readonly dir = new THREE.Vector3(0, 0, 1);
  private readonly aim = new THREE.Vector3(0, 0, 1);
  private readonly q = new THREE.Quaternion();

  constructor(scene: THREE.Scene, pipeline: GamePipeline, kit: Kit, private readonly world: World) {
    super(world.sea);
    const { paint, glass } = world.skins;
    const skins = { paint, glass, glow: glowMaterial(this.lampLevel) };
    this.root.name = 'rescue-seven';
    this.root.add(assemble(kit.get('boat'), skins, 'boat'));
    this.radar = assemble(kit.get('boat_radar'), skins, 'radar', false);
    this.root.add(this.radar);
    this.lamp.add(assemble(kit.get('boat_light'), { paint, glass, glow: glowMaterial(this.blueLevel) }, 'searchlight', false));
    this.root.add(this.lamp);
    this.cone = lightCone(75, 0.16, 7.5, new THREE.Color(1, 0.95, 0.82), this.uCone);
    this.light.castShadow = false;
    scene.add(this.root, this.cone, this.light, this.light.target);
    pipeline.hideFromPrePass(this.cone);
    this.radar.position.copy(RADAR);
    this.lamp.position.copy(SEARCHLIGHT);
  }

  get inShoal(): boolean {
    return depthAt(this.hull.position.x, this.hull.position.z) < 2.2;
  }

  /** Where the searchlight points: at `target` when it is near enough, else ahead. */
  present(dt: number, alpha: number, target: Spot | null): void {
    const { hull, world } = this;
    hull.interpolate(alpha);
    this.root.position.copy(hull.renderPosition);
    this.root.quaternion.copy(hull.renderQuaternion);
    this.root.updateMatrixWorld();
    this.radar.rotation.y += dt * 2.4;
    this.blueLevel.value = uTime.value % 1.1 < 0.12 || (uTime.value % 1.1 > 0.22 && uTime.value % 1.1 < 0.34) ? 1 : 0.08;

    this.root.localToWorld(this.from.copy(SEARCHLIGHT));
    const sway = Math.sin(uTime.value * 0.5) * 0.12;
    this.aim.set(Math.sin(hull.renderYaw + sway), -0.075, Math.cos(hull.renderYaw + sway));
    if (target) {
      const d = Math.hypot(target.x - this.from.x, target.z - this.from.z);
      if (d < 150 && d > 1) this.aim.set((target.x - this.from.x) / d, Math.max(-0.7, -this.from.y / d + 0.012), (target.z - this.from.z) / d);
    }
    this.dir.lerp(this.aim.normalize(), 1 - Math.exp(-dt * 2.6)).normalize();
    const on = Math.max(0, world.dusk - 0.25) / 0.75;
    this.light.position.copy(this.from);
    this.light.target.position.copy(this.from).addScaledVector(this.dir, 20);
    this.light.intensity = on * 1200;
    world.sea.setSpot(0, on > 0.01 ? { position: this.from, direction: this.dir, color: this.light.color, intensity: on * 2.3, angle: 17, range: 62 } : null);
    this.cone.position.copy(this.from);
    this.cone.quaternion.setFromUnitVectors(FORWARD, this.dir);
    this.uCone.value = on * (0.05 + world.now.rain * 0.09);
    this.lamp.quaternion.copy(this.q.copy(this.root.quaternion).invert()).multiply(this.cone.quaternion);

    world.foam.wake({ x: hull.renderPosition.x, z: hull.renderPosition.z, yaw: hull.renderYaw, speed: hull.speed * Math.min(1, hull.wet * 1.4), length: hull.spec.length, beam: hull.spec.beam, thrust: hull.propWet ? Math.abs(hull.power) : 0 }, dt);
  }

  /** Lamps on the boat, in the world: for halos. */
  get searchlight(): { at: THREE.Vector3; dir: THREE.Vector3; on: number } {
    return { at: this.from, dir: this.dir, on: Math.max(0, this.world.dusk - 0.25) / 0.75 };
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1);
/** The radar bar turns on top of the A-frame. */
const RADAR = new THREE.Vector3(0, 3.06, -2.31);
