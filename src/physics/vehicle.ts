/**
 * Drivable Metamaterial & Optical Retroreflection GT Sports Coupe (`VehicleActor`):
 *  - 4-wheel terrain-conforming suspension (samples `heightAt` at each wheel corner for real pitch & roll!)
 *  - Responsive arcade-sim vehicle physics: acceleration, steering, handbrake drift, boost & tree collision
 *  - Photonic structural-color chameleon paint (emerald -> cobalt -> violet -> gold flop + 3D metallic flakes),
 *    2×2 twill carbon-fiber aero kit, optical corner-cube retroreflective stripes/plates & glowing DRL/taillights!
 *  - WebGPU/TSL node materials: the paint is a clearcoated, iridescent `MeshPhysicalNodeMaterial` with the
 *    `'metamaterial-paint'` shaderfx feature (`metamaterialPaintColor`, shared with Render Lab's car exhibit), the
 *    safety stripes / plate carry the `'retroreflect'` emissive feature (`retroreflectEmissive`).
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { materialColor, uniform, vec4 } from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';
import { metamaterialPaintColor, retroreflectEmissive } from '../webgpu/materials/surfaceFx';
import { VEHICLE_SOLIDS, type CollisionWorld, type ResolveResult } from './collision';
import { InterpolatedPose } from './interpolation';

function prep(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  src.dispose();
  return g;
}

/** Paint finishes of {@link VehicleActor.setPaintMode} (the first three match Render Lab's car exhibit). */
export type VehiclePaintMode = 'metamaterial flop' | 'retro-rally white' | 'liquid obsidian' | 'custom';
const PAINT_MODES: Record<VehiclePaintMode, number> = { 'metamaterial flop': 0, 'retro-rally white': 1, 'liquid obsidian': 2, custom: 3 };
/** `setPaintColor` hexes that select a preset finish instead of the custom-colour flop (the demos' paint buttons). */
const PRESET_PAINT_HEX: Record<number, VehiclePaintMode> = { 0x0b6b66: 'metamaterial flop', 0xe2e8f0: 'retro-rally white', 0x161a24: 'liquid obsidian' };

export interface VehicleInput {
  throttle: number;   // [-1, 1]
  steer: number;      // [-1, 1]
  handbrake: boolean;
  boost: boolean;
}

export class VehicleActor {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  velY = 0;
  grounded = true;
  /** Tunable per-archetype handling parameters (defaults match sports coupe). */
  maxSpeed = 20.5;
  boostMaxSpeed = 29.0;
  accel = 14.5;
  turnRate = 3.1;
  /** Current front-wheel steer angle (radians, read-only for gameplay/FX code). */
  steerAngle = 0;
  /**
   * Interpolated render pose. Valid after every `update()` (= latest simulated pose) and refined by
   * `interpolate(alpha)` each render frame. Feed this (not `position`) to cameras / render-rate FX.
   */
  readonly renderPosition = new THREE.Vector3();
  renderYaw = 0;
  private readonly pose = new InterpolatedPose();
  private snapNext = false;
  private readonly resolveScratch: ResolveResult = {
    x: 0, z: 0, hit: false, normalX: 0, normalZ: 0, penetration: 0, hitId: null, hitTag: null,
  };
  private wheelSpin = 0;
  private pitch = 0;
  private roll = 0;
  private readonly bodyMat: THREE.MeshStandardNodeMaterial;

  private readonly bodyTilt = new THREE.Group();
  private readonly proceduralRoot = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private customModel: THREE.Object3D | null = null;
  private customFrontWheels: THREE.Object3D[] = [];
  private customPaintMats: THREE.MeshStandardMaterial[] = [];
  private customTailMats: THREE.MeshStandardMaterial[] = [];
  private customHeadMats: THREE.MeshStandardMaterial[] = [];
  private readonly uSunDir = uniform(new THREE.Vector3(0.4, 0.4, 0.8));
  private readonly uSunCol = uniform(new THREE.Color(0xffe0b2));
  private readonly uNight = uniform(0);
  private readonly uPaintMode = uniform(0);
  private readonly tailMat: THREE.MeshStandardNodeMaterial;
  private readonly headMat: THREE.MeshStandardNodeMaterial;

  constructor(
    scene: THREE.Scene,
    private readonly heightAt: (x: number, z: number) => number,
    startPos = new THREE.Vector3(0, 0, 0),
    private readonly waterLevel = -0.2,
    opts?: { simpleMaterials?: boolean },
  ) {
    const simple = opts?.simpleMaterials === true;
    this.position.set(startPos.x, Math.max(waterLevel + 0.1, heightAt(startPos.x, startPos.z)), startPos.z);
    this.group.position.copy(this.position);
    this.group.add(this.bodyTilt);
    this.bodyTilt.add(this.proceduralRoot);

    // 1. Sculpted GT Coupe Body — Photonic Metamaterial Chameleon Paint + 3D Metallic Flakes
    const side = new THREE.Shape();
    side.moveTo(-2.12, 0.28); side.lineTo(-2.16, 0.68); side.lineTo(-2.04, 0.88);
    side.lineTo(-1.30, 0.94); side.lineTo(-0.55, 1.24); side.lineTo(0.28, 1.23);
    side.lineTo(0.86, 0.88); side.lineTo(1.78, 0.74); side.lineTo(2.14, 0.56);
    side.lineTo(2.16, 0.30); side.lineTo(1.88, 0.24); side.lineTo(-1.88, 0.24);
    side.closePath();

    const core = new THREE.ExtrudeGeometry(side, { depth: 1.56, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.09, bevelSegments: 4 });
    core.translate(0, 0, -0.78);
    core.rotateY(-Math.PI * 0.5);
    const bodyParts = [prep(core)];
    for (const sx of [-1, 1]) {
      for (const wz of [1.34, -1.32]) {
        const arch = new THREE.CylinderGeometry(0.44, 0.46, 0.26, 16, 1, false, 0, Math.PI);
        arch.rotateZ(Math.PI * 0.5);
        arch.scale(1, 0.92, 1.15);
        arch.translate(sx * 0.84, 0.42, wz);
        bodyParts.push(prep(arch));
      }
    }
    const bodyGeo = mergeGeometries(bodyParts)!;
    for (const g of bodyParts) g.dispose();

    this.bodyMat = simple
      ? new THREE.MeshStandardNodeMaterial({ color: 0x0b6b66, metalness: 0.82, roughness: 0.22 })
      : new THREE.MeshPhysicalNodeMaterial({
          color: 0x0b6b66,
          metalness: 0.82,
          roughness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          iridescence: 0.85,
          iridescenceIOR: 1.48,
          iridescenceThicknessMinimum: 240,
          iridescenceThicknessMaximum: 620,
        });
    this.bodyMat.name = 'vehicle metamaterial paint';
    const bodyMat = this.bodyMat;
    const uSunDir = this.uSunDir, uPaintMode = this.uPaintMode, uNight = this.uNight;
    if (!simple) {
      fx(bodyMat).add({
        id: 'metamaterial-paint',
        slots: {
          color: (prev) => vec4(metamaterialPaintColor({ sunDir: uSunDir, paintMode: uPaintMode, customColor: prev.rgb, flakeScale: 68 }), prev.a),
        },
      });
    }
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.proceduralRoot.add(bodyMesh);

    // 2. Polarized Cabin Glass
    const gParts: THREE.BufferGeometry[] = [];
    const ws = new THREE.BoxGeometry(1.50, 0.05, 0.80); ws.rotateX(0.52); ws.translate(0, 1.12, 0.64); gParts.push(prep(ws));
    const rg = new THREE.BoxGeometry(1.46, 0.05, 0.88); rg.rotateX(-0.36); rg.translate(0, 1.14, -1.00); gParts.push(prep(rg));
    for (const sx of [-1, 1]) {
      const sw = new THREE.BoxGeometry(0.05, 0.28, 1.24); sw.rotateZ(sx * 0.16); sw.translate(sx * 0.91, 1.07, -0.14); gParts.push(prep(sw));
    }
    const glassMat = simple
      ? new THREE.MeshStandardNodeMaterial({ color: 0x0a131f, roughness: 0.1, metalness: 0.6 })
      : new THREE.MeshPhysicalNodeMaterial({ color: 0x0a131f, roughness: 0.06, metalness: 0.6, clearcoat: 1.0, clearcoatRoughness: 0.03, iridescence: 0.4, iridescenceIOR: 1.38 });
    const glassMesh = new THREE.Mesh(mergeGeometries(gParts)!, glassMat);
    for (const g of gParts) g.dispose();
    this.proceduralRoot.add(glassMesh);

    // 3. Carbon Aero Kit (splitter, skirts, wing mirrors, hood intake, diffuser, exhausts & GT wing)
    const aParts: THREE.BufferGeometry[] = [];
    const spl = new THREE.BoxGeometry(1.94, 0.055, 0.54); spl.translate(0, 0.21, 2.02); aParts.push(prep(spl));
    const grille = new THREE.BoxGeometry(1.18, 0.22, 0.08); grille.translate(0, 0.40, 2.24); aParts.push(prep(grille));
    const scoop = new THREE.BoxGeometry(0.54, 0.06, 0.55); scoop.rotateX(0.14); scoop.translate(0, 0.84, 1.25); aParts.push(prep(scoop));
    const dif = new THREE.BoxGeometry(1.80, 0.16, 0.42); dif.translate(0, 0.25, -2.06); aParts.push(prep(dif));
    const wing = new THREE.BoxGeometry(1.88, 0.05, 0.34); wing.rotateX(-0.14); wing.translate(0, 1.18, -2.02); aParts.push(prep(wing));
    for (const sx of [-1, 1]) {
      const sk = new THREE.BoxGeometry(0.10, 0.10, 2.18); sk.translate(sx * 0.96, 0.24, 0.02); aParts.push(prep(sk));
      const mir = new THREE.BoxGeometry(0.18, 0.09, 0.12); mir.translate(sx * 1.03, 0.96, 0.52); aParts.push(prep(mir));
      const py = new THREE.BoxGeometry(0.045, 0.34, 0.22); py.translate(sx * 0.54, 1.0, -1.96); aParts.push(prep(py));
      const ep = new THREE.BoxGeometry(0.035, 0.24, 0.44); ep.translate(sx * 0.95, 1.18, -2.02); aParts.push(prep(ep));
      // Twin exhaust barrels per side
      for (const ex of [-0.07, 0.07]) {
        const pipe = new THREE.CylinderGeometry(0.045, 0.045, 0.18, 10);
        pipe.rotateX(Math.PI * 0.5);
        pipe.translate(sx * 0.56 + ex, 0.26, -2.26);
        aParts.push(prep(pipe));
      }
    }
    const aeroMat = simple
      ? new THREE.MeshStandardNodeMaterial({ color: 0x16191f, roughness: 0.32, metalness: 0.35 })
      : new THREE.MeshPhysicalNodeMaterial({ color: 0x16191f, roughness: 0.28, metalness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.12 });
    const aeroMesh = new THREE.Mesh(mergeGeometries(aParts)!, aeroMat);
    for (const g of aParts) g.dispose();
    aeroMesh.castShadow = true;
    this.proceduralRoot.add(aeroMesh);

    // 4. Optical Corner-Cube Retroreflective Safety Stripes & Rear Plate
    const rParts: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const st = new THREE.BoxGeometry(0.03, 0.10, 2.0); st.translate(sx * 0.97, 0.46, 0.02); rParts.push(prep(st));
    }
    const rp = new THREE.BoxGeometry(0.48, 0.14, 0.03); rp.translate(0, 0.48, -2.33); rParts.push(prep(rp));
    const retroMat = simple
      ? new THREE.MeshStandardNodeMaterial({ color: 0xf4c531, roughness: 0.26, metalness: 0.2 })
      : new THREE.MeshPhysicalNodeMaterial({ color: 0xf4c531, roughness: 0.22, metalness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.05 });
    retroMat.name = 'vehicle retroreflective stripes';
    if (!simple) {
      fx(retroMat).add({
        id: 'retroreflect',
        slots: {
          emissive: (prev) => prev.add(retroreflectEmissive({ sunDir: uSunDir, night: uNight, baseColor: materialColor.rgb.mul(0.42), prismScale: 42 })),
        },
      });
    }
    this.proceduralRoot.add(new THREE.Mesh(mergeGeometries(rParts)!, retroMat));
    for (const g of rParts) g.dispose();

    // 5. Glowing LED DRL Headlights & Full-Width Ruby Tail Lightbar
    this.headMat = new THREE.MeshStandardNodeMaterial({ color: 0xf2f8ff, emissive: 0xd8f0ff, emissiveIntensity: 3.2 });
    const hParts: THREE.BufferGeometry[] = [];
    for (const sx of [-0.66, 0.66]) {
      const d = new THREE.BoxGeometry(0.40, 0.085, 0.08); d.rotateY(sx * -0.22); d.translate(sx, 0.58, 2.27); hParts.push(prep(d));
    }
    this.proceduralRoot.add(new THREE.Mesh(mergeGeometries(hParts)!, this.headMat));
    for (const g of hParts) g.dispose();

    this.tailMat = new THREE.MeshStandardNodeMaterial({ color: 0xff1c16, emissive: 0xff0804, emissiveIntensity: 1.0 });
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.095, 0.065), this.tailMat);
    tail.position.set(0, 0.72, -2.31);
    this.proceduralRoot.add(tail);

    // 6. Four Independently Steering & Spinning Forged Alloy Wheels + Red Brake Calipers
    const tireMat = new THREE.MeshStandardNodeMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.02 });
    const rimMat = new THREE.MeshStandardNodeMaterial({ color: 0xdbe2ec, roughness: 0.24, metalness: 0.94 });
    const caliperMat = new THREE.MeshStandardNodeMaterial({ color: 0xe11d48, roughness: 0.35, metalness: 0.45 });
    const tireGeo = new THREE.CylinderGeometry(0.355, 0.355, 0.27, 22);
    tireGeo.rotateZ(Math.PI * 0.5);
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.285, 10);
    rimGeo.rotateZ(Math.PI * 0.5);
    const calGeo = new THREE.BoxGeometry(0.10, 0.16, 0.12);

    const coords: [number, number][] = [[-0.90, 1.34], [0.90, 1.34], [-0.90, -1.32], [0.90, -1.32]];
    for (const [wx, wz] of coords) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.355, wz);
      const tM = new THREE.Mesh(tireGeo, tireMat); tM.castShadow = true;
      const rM = new THREE.Mesh(rimGeo, rimMat);
      const cM = new THREE.Mesh(calGeo, caliperMat);
      cM.position.set(Math.sign(wx) * 0.04, 0.02, -0.10);
      pivot.add(tM, rM, cM);
      this.proceduralRoot.add(pivot);
      this.wheels.push(pivot);
    }

    scene.add(this.group);
    this.syncTerrain(1);
    this.commitVisualPose();
    this.pose.snap();
  }

  /** Shift the latest committed pose into the "previous" slot. Called automatically at the start of `update()`. */
  capturePrevious(): void {
    this.pose.capturePrevious();
  }

  /**
   * Record `group`'s current transform as the latest simulated pose. Called automatically at the end of
   * `update()`; call it yourself (inside the fixed step) if you overwrite `group`'s transform afterwards.
   */
  commitVisualPose(): void {
    this.pose.commit(this.group.position, this.group.quaternion, this.yaw);
    this.renderPosition.copy(this.group.position);
    this.renderYaw = this.yaw;
    if (this.snapNext) {
      this.snapNext = false;
      this.pose.snap();
    }
  }

  /** Render-frame hook: place `group` at `lerp(previous, current, alpha)` (alpha from `EngineLoop.onRender`). */
  interpolate(alpha: number): void {
    this.pose.apply(this.group, alpha);
    this.renderPosition.copy(this.group.position);
    this.renderYaw = this.pose.yawAt(alpha);
  }

  /** Call after teleporting (setting `position` / `yaw` directly) so the jump is not smeared across a frame. */
  resetInterpolation(): void {
    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.pitch, this.yaw, this.roll);
    this.snapNext = true;
    this.commitVisualPose();
  }

  update(
    dt: number,
    input: VehicleInput | null,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    night: number,
    treeColliders: readonly [number, number, number][] = [],
    collisionWorld?: CollisionWorld,
  ): boolean {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.04);
    this.capturePrevious();
    this.uSunDir.value.copy(sunDir);
    this.uSunCol.value.copy(sunCol);
    this.uNight.value = night;

    let hitSomething = false;
    const throttle = input ? input.throttle : 0;
    const steer = input ? input.steer : 0;
    const brake = input ? input.handbrake || (throttle < -0.1 && this.speed > 0.5) : false;

    const maxSpd = input?.boost ? Math.max(this.boostMaxSpeed, this.maxSpeed * 1.38) : this.maxSpeed;
    const acc = input?.boost ? this.accel * 1.48 : this.accel;
    if (Math.abs(throttle) > 0.04) {
      this.speed += throttle * acc * safeDt;
    } else {
      this.speed *= Math.exp(-safeDt * 2.2);
    }
    if (input?.handbrake) this.speed *= Math.exp(-safeDt * 4.5);
    this.speed = THREE.MathUtils.clamp(this.speed, -8.5, maxSpd);

    // Steering with speed-sensitive curve & playful handbrake drift turn-rate boost
    const targetSteer = -steer * 0.52;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, safeDt * 10);
    const speedFactor = Math.min(1, Math.abs(this.speed) / 3.5);
    const driftBoost = input?.handbrake ? 1.45 : 1.0;
    this.yaw += this.steerAngle * speedFactor * driftBoost * Math.sign(this.speed || 1) * safeDt * this.turnRate;

    const nextX = this.position.x + Math.sin(this.yaw) * this.speed * safeDt;
    const nextZ = this.position.z + Math.cos(this.yaw) * this.speed * safeDt;

    // Soft waterline & world-bounds guard (keeps car out of deep lake; CollisionWorld handles map walls)
    const nextH = this.heightAt(nextX, nextZ);
    if (nextH > this.waterLevel - 0.15 && Math.hypot(nextX, nextZ) < 950) {
      this.position.x = nextX;
      this.position.z = nextZ;
    } else {
      this.speed *= -0.35;
      hitSomething = true;
    }

    // Legacy tree trunk push-out (linear scan) — only when no CollisionWorld is supplied; with a world the
    // trees should be registered as circles in its spatial hash and are resolved below.
    for (let i = 0; !collisionWorld && i < treeColliders.length; i++) {
      const [tx, tz, tr] = treeColliders[i];
      const dx = this.position.x - tx;
      const dz = this.position.z - tz;
      const minR = tr + 1.15;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR * minR && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this.position.x = tx + (dx / d) * minR;
        this.position.z = tz + (dz / d) * minR;
        this.speed *= 0.4;
        hitSomething = true;
      }
    }

    // Spatial CollisionWorld AABB & circle wall-slide resolution
    if (collisionWorld) {
      const res = collisionWorld.resolveCircle(this.position.x, this.position.z, 1.32, VEHICLE_SOLIDS, this.resolveScratch);
      if (res.hit) {
        this.position.x = res.x;
        this.position.z = res.z;
        // Project velocity along wall tangent so cars scrape/slide smoothly instead of dead-stopping.
        // Use the TRAVEL direction (facing × sign(speed)) so reversing into a wall also bleeds speed.
        const dir = this.speed < 0 ? -1 : 1;
        const fx = Math.sin(this.yaw) * dir;
        const fz = Math.cos(this.yaw) * dir;
        const intoWall = -(fx * res.normalX + fz * res.normalZ);
        if (intoWall > 0.15) {
          this.speed *= Math.max(0.2, 1 - intoWall * 0.72);
          hitSomething = true;
        }
      }
    }

    // Spin & steer visible wheels
    this.wheelSpin += (this.speed * safeDt) / 0.355;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.rotation.order = 'YXZ';
      w.rotation.y = i < 2 ? this.steerAngle : 0;
      w.rotation.x = this.wheelSpin;
    }
    for (const fw of this.customFrontWheels) {
      fw.rotation.y = this.steerAngle;
      const r = fw.userData.wheelRadius;
      if (r) fw.rotation.x = (fw.rotation.x + this.speed * safeDt / r) % (Math.PI * 2);
    }

    const headIntensity = THREE.MathUtils.lerp(2.4, 7.2, night);
    const tailIntensity = (brake ? 6.5 : 2.0) + night * 2.5;
    // The procedural lamps sit in a physically exposed (auto-EV) frame: scaled so the ruby lightbar stays red instead
    // of burning through to orange/white at night (custom GLB lamps keep the shared 0.85 factor).
    this.headMat.emissiveIntensity = headIntensity * 0.6;
    this.tailMat.emissiveIntensity = tailIntensity * 0.4;
    for (const hm of this.customHeadMats) hm.emissiveIntensity = headIntensity * 0.85;
    for (const tm of this.customTailMats) tm.emissiveIntensity = tailIntensity * 0.85;

    this.syncTerrain(safeDt);
    this.commitVisualPose();
    return hitSomething;
  }

  /**
   * Update the looks only, without moving the car: for games that drive it with their own physics (Curbside's
   * `stepVehicle`) instead of {@link update}. Sun / night shading, the front wheels turned to `steerAngle` (rad, the
   * original Curbside's `-steer × 0.5`) and spun by the distance driven, the lamps on (`lamps` 0..1) and the brake
   * lights (`brake` 0..1, e.g. from render-side motion tracking).
   */
  syncLooks(dt: number, sunDir: THREE.Vector3, sunCol: THREE.Color, night: number, steerAngle: number, brake: number, lamps = 1): void {
    this.uSunDir.value.copy(sunDir);
    this.uSunCol.value.copy(sunCol);
    this.uNight.value = night;
    this.steerAngle = steerAngle;
    this.wheelSpin += (this.speed * Math.max(0, dt)) / 0.355;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.rotation.order = 'YXZ';
      w.rotation.y = i < 2 ? steerAngle : 0;
      w.rotation.x = this.wheelSpin;
    }
    for (const fw of this.customFrontWheels) {
      fw.rotation.y = steerAngle;
      const r = fw.userData.wheelRadius;
      if (r) fw.rotation.x = (fw.rotation.x + this.speed * Math.max(0, dt) / r) % (Math.PI * 2);
    }
    const headIntensity = THREE.MathUtils.lerp(2.4, 7.2, night) * lamps;
    const tailIntensity = 2.0 * lamps + 4.5 * brake + night * 2.5 * lamps;
    this.headMat.emissiveIntensity = headIntensity * 0.6;
    this.tailMat.emissiveIntensity = tailIntensity * 0.4;
    for (const hm of this.customHeadMats) hm.emissiveIntensity = headIntensity * 0.85;
    for (const tm of this.customTailMats) tm.emissiveIntensity = tailIntensity * 0.85;
  }

  /**
   * Swap the procedural GT Coupe body for a detailed Blender GLB vehicle while keeping ALL
   * suspension, drift, ramp-jump, steering & paint-swap physics intact! Pass `null` to restore default.
   */
  attachCustomModel(
    model: THREE.Object3D | null,
    opts?: {
      frontWheels?: THREE.Object3D[];
      paintMats?: THREE.MeshStandardMaterial[];
      headMats?: THREE.MeshStandardMaterial[];
      tailMats?: THREE.MeshStandardMaterial[];
    },
  ): void {
    if (this.customModel) {
      this.customModel.removeFromParent();
    }
    this.customModel = model;
    this.customFrontWheels = opts?.frontWheels ?? [];
    this.customPaintMats = opts?.paintMats ?? [];
    this.customHeadMats = opts?.headMats ?? [];
    this.customTailMats = opts?.tailMats ?? [];
    this.proceduralRoot.visible = !model;
    if (model) {
      this.bodyTilt.add(model);
    }
  }

  /**
   * Switch vehicle body base tint dynamically. The demos' preset hexes select the matching photonic finish
   * (`0x0b6b66` metamaterial flop, `0xe2e8f0` pearl rally white, `0x161a24` liquid obsidian); any other colour is
   * painted as a custom base with a structural-colour flop (see {@link setPaintMode}).
   */
  setPaintColor(hex: number, metalness = 0.82): void {
    this.bodyMat.color.setHex(hex);
    this.bodyMat.metalness = metalness;
    this.uPaintMode.value = PAINT_MODES[PRESET_PAINT_HEX[hex] ?? 'custom'];
    for (const pm of this.customPaintMats) {
      pm.color.setHex(hex);
      pm.metalness = Math.min(0.75, metalness);
    }
  }

  /** Select a paint finish explicitly (`'custom'` uses the body colour set by {@link setPaintColor}). */
  setPaintMode(mode: VehiclePaintMode): void {
    this.uPaintMode.value = PAINT_MODES[mode];
  }

  /** Current paint finish. */
  get paintMode(): VehiclePaintMode {
    return (Object.keys(PAINT_MODES) as VehiclePaintMode[]).find((k) => PAINT_MODES[k] === this.uPaintMode.value) ?? 'custom';
  }

  private syncTerrain(dt: number): void {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const hFL = this.heightAt(this.position.x + cy * 0.9 + sy * 1.34, this.position.z - sy * 0.9 + cy * 1.34);
    const hFR = this.heightAt(this.position.x - cy * 0.9 + sy * 1.34, this.position.z + sy * 0.9 + cy * 1.34);
    const hRL = this.heightAt(this.position.x + cy * 0.9 - sy * 1.32, this.position.z - sy * 0.9 - cy * 1.32);
    const hRR = this.heightAt(this.position.x - cy * 0.9 - sy * 1.32, this.position.z + sy * 0.9 - cy * 1.32);
    const avgY = (hFL + hFR + hRL + hRR) * 0.25;
    const slopePitch = Math.atan2(((hRL + hRR) - (hFL + hFR)) * 0.5, 2.66);

    // True airborne jump & landing physics off hills/ramps!
    const safeDt = Math.min(dt, 0.04);
    if (this.grounded) {
      // Launch into air when cresting a sharp ramp at high speed
      const riseRate = (avgY - this.position.y) / Math.max(0.008, safeDt);
      if (this.position.y > avgY + 0.18 && Math.abs(this.speed) > 9.0) {
        this.grounded = false;
      } else {
        this.velY = THREE.MathUtils.clamp(riseRate, -2, 12);
        this.position.y += (avgY - this.position.y) * Math.min(1, safeDt * 18);
      }
    } else {
      this.velY -= 19.5 * safeDt;
      this.position.y += this.velY * safeDt;
      if (this.position.y <= avgY) {
        this.position.y = avgY;
        this.velY = 0;
        this.grounded = true;
      }
    }

    const targetPitch = this.grounded ? slopePitch : THREE.MathUtils.clamp(-this.velY * 0.035, -0.35, 0.35);
    // FL/RL sample local +X (left of a +Z-forward car). With YXZ Euler a positive roll raises +X, so the
    // roll must follow (left - right): ground higher on the left lifts the left side.
    const targetRoll = (this.grounded ? Math.atan2(((hFL + hRL) - (hFR + hRR)) * 0.5, 1.8) : 0)
      - this.steerAngle * Math.min(1, Math.abs(this.speed) / 14) * 0.14;

    const k = Math.min(1, safeDt * 11);
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;

    this.group.position.copy(this.position);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.pitch, this.yaw, this.roll);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
