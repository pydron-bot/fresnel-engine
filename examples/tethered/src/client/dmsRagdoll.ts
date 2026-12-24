/**
 * Fresnel DMS Elimination Ragdolls for TETHER (`examples/tethered/src/client/dmsRagdoll.ts`):
 *
 * Replaces static disappearing corpses on eliminations with real 21-body XPBD `ArticulatedHumanoid`
 * ragdolls powered by Fresnel Engine's `DmsSupervisor`, strictly capped to `MAX_RAGDOLLS = 4`
 * pooled slots so 8v8 matches stay fast even on mobile.
 *
 * Uses `three/webgpu` with Fresnel's XPBD humanoid and DMS supervisor.
 */
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY, ArticulatedHumanoid } from '../../../../src/physics/articulatedBody';
import { DmsSupervisor } from '../../../../src/physics/dmsSupervisor';
import { TEAM_COLORS } from './models.ts';
import type { Player } from '../sim/world.ts';

const B = ARTICULATED_BODY;
const RAGDOLL_LIFE = 6.5;

const LIMB_DIMS: readonly [number, number, number][] = [
  [0.29, 0.17, 0.20], // pelvis
  [0.25, 0.21, 0.17], // spine
  [0.37, 0.30, 0.24], // chest
  [0.10, 0.10, 0.10], // neck
  [0.22, 0.25, 0.24], // head
  [0.12, 0.29, 0.12], // upperArmL
  [0.095, 0.26, 0.095], // lowerArmL
  [0.12, 0.29, 0.12], // upperArmR
  [0.095, 0.26, 0.095], // lowerArmR
  [0.155, 0.43, 0.155], // thighL
  [0.12, 0.41, 0.12], // shinL
  [0.11, 0.09, 0.24], // footL
  [0.155, 0.43, 0.155], // thighR
  [0.12, 0.41, 0.12], // shinR
  [0.11, 0.09, 0.24], // footR
  [0.08, 0.095, 0.08], // handL
  [0.08, 0.095, 0.08], // handR
  [0.09, 0.055, 0.08], // toeL
  [0.09, 0.055, 0.08], // toeR
  [0.11, 0.08, 0.10], // clavicleL
  [0.11, 0.08, 0.10], // clavicleR
];

interface RagdollSlot {
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  plateHex: number;
  trimHex: number;
  lightHex: number;
  active: boolean;
  life: number;
}

const BOX_BODIES: readonly number[] = [
  B.PELVIS, B.SPINE, B.CHEST, B.NECK,
  B.FOOT_L, B.FOOT_R, B.HAND_L, B.HAND_R,
  B.TOE_L, B.TOE_R, B.CLAVICLE_L, B.CLAVICLE_R,
];
const LIMB_BODIES: readonly number[] = [
  B.UPPER_ARM_L, B.LOWER_ARM_L, B.UPPER_ARM_R, B.LOWER_ARM_R,
  B.THIGH_L, B.SHIN_L, B.THIGH_R, B.SHIN_R,
];
const ARMOR_SET = new Set<number>([
  B.PELVIS, B.CHEST, B.THIGH_L, B.THIGH_R, B.UPPER_ARM_L, B.UPPER_ARM_R, B.CLAVICLE_L, B.CLAVICLE_R,
]);
const DARK_HEX = 0x1b212a;

export class TetherDmsRagdollPool {
  private readonly slots: RagdollSlot[] = [];
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly headGeo = new THREE.SphereGeometry(0.54, 12, 10);
  private readonly limbGeo = new THREE.CylinderGeometry(0.46, 0.38, 1.0, 8);
  private readonly armorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.55 });
  private readonly glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly boxInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly glowInst: THREE.InstancedMesh;
  private readonly tmpImp = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpOff = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpCol = new THREE.Color();
  private floorY = 0;
  private readonly env = { heightAt: (_x: number, _z: number) => this.floorY };
  private nextSlot = 0;

  constructor(
    scene: THREE.Scene,
    private readonly floorBelow: (x: number, y: number, z: number) => number,
    maxSlots = 4,
    private readonly pushOut?: (p: { x: number; y: number; z: number }, r: number) => void,
  ) {
    this.scene = scene;
    const count = Math.max(2, Math.min(8, maxSlots));
    this.group.name = 'tether-ragdolls';
    // 4 pooled instanced batches replace up to 4 × 24 = 96 per-limb draw calls during firefights.
    const mkInst = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow: boolean, name: string) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.name = name;
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Ensure instanceColor buffer exists upfront so WebGPU/WebGL shaders bind it before the first kill.
      m.setColorAt(0, this.tmpCol.setRGB(1, 1, 1));
      if (m.instanceColor) m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    this.boxInst = mkInst(this.unitBox, this.armorMat, count * (BOX_BODIES.length + 1), true, 'ragdoll_boxes');
    this.limbInst = mkInst(this.limbGeo, this.armorMat, count * LIMB_BODIES.length, true, 'ragdoll_limbs');
    this.headInst = mkInst(this.headGeo, this.armorMat, count, true, 'ragdoll_heads');
    this.glowInst = mkInst(this.unitBox, this.glowMat, count * 2, false, 'ragdoll_glows');
    scene.add(this.group);

    for (let s = 0; s < count; s++) {
      const rig = new ArticulatedHumanoid();
      this.slots.push({
        rig,
        dms: new DmsSupervisor(rig),
        plateHex: 0x3b82f6,
        trimHex: 0x1b2f52,
        lightHex: 0x3b82f6,
        active: false,
        life: 0,
      });
    }
  }

  /** Spawn a physical DMS ragdoll at the eliminated combat frame's exact pose & velocity. */
  spawn(victim: Player, killerPos?: { x: number; y: number; z: number } | null, weaponKey?: string | number): void {
    const slot = this.slots[this.nextSlot % this.slots.length];
    this.nextSlot++;
    const tc = TEAM_COLORS[victim.team] ?? TEAM_COLORS[0];
    slot.plateHex = tc.plate;
    slot.trimHex = tc.trim;
    slot.lightHex = tc.light;

    slot.rig.clearAllPins();
    slot.rig.resetStanding(victim.pos.x, victim.pos.y, victim.pos.z, victim.yaw);
    slot.dms.resetCharacterState();
    slot.dms.reset(0);

    // Carry the player's momentum directly into every body part
    for (let i = 0; i < B.COUNT; i++) {
      slot.rig.bodies[i].vel.set(victim.vel.x * 0.75, Math.min(3.5, victim.vel.y * 0.4), victim.vel.z * 0.75);
    }

    // Directional hit impulse scaled by weapon lethality (rockets, rail & roadkills fly hard!)
    let dx = -Math.sin(victim.yaw);
    let dz = -Math.cos(victim.yaw);
    if (killerPos) {
      const rx = victim.pos.x - killerPos.x;
      const rz = victim.pos.z - killerPos.z;
      const len = Math.hypot(rx, rz);
      if (len > 0.1) {
        dx = rx / len;
        dz = rz / len;
      }
    }
    const wk = String(weaponKey ?? '').toLowerCase();
    const isExplosive = wk.includes('hydra') || wk.includes('mortar') || wk.includes('grenade') || wk.includes('mine') || wk.includes('boom') || wk.includes('arccombo');
    const isHeavy = wk.includes('rail') || wk.includes('roadkill') || wk.includes('scatter');
    const impMag = isExplosive ? 95 : isHeavy ? 68 : 42;
    const upKick = isExplosive ? 38 : isHeavy ? 14 : 6;
    this.tmpImp.set(dx * impMag, upKick, dz * impMag);

    slot.dms.send('setCharacterHealth', { health: 0 }); // stay down after collapsing — never stand back up as a dead frame!
    slot.dms.send('bodyRelax', { duration: RAGDOLL_LIFE });
    slot.rig.applyImpulseAtBody(B.CHEST, this.tmpImp);
    slot.active = true;
    slot.life = RAGDOLL_LIFE;
    this.flushInstances();
  }

  update(dt: number): void {
    const stepDt = Math.min(1 / 30, Math.max(0.001, dt));
    let any = false;
    for (let s = 0; s < this.slots.length; s++) {
      const slot = this.slots[s];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        continue;
      }
      any = true;
      // The floor under the body, looked up from just above it: catwalks hold it, and it falls off their edges.
      const pelvis = slot.rig.bodies[B.PELVIS].pos;
      this.floorY = this.floorBelow(pelvis.x, pelvis.y + 0.5, pelvis.z);
      slot.dms.step(stepDt, this.env);
      if (this.pushOut) {
        for (const idx of [B.PELVIS, B.CHEST, B.HEAD, B.SHIN_L, B.SHIN_R]) {
          const b = slot.rig.bodies[idx];
          this.pushOut(b.pos, idx === B.CHEST ? 0.24 : 0.16);
        }
      }
    }
    if (any || this.boxInst.count > 0) this.flushInstances();
  }

  clear(): void {
    for (const slot of this.slots) slot.active = false;
    this.flushInstances();
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.unitBox.dispose();
    this.headGeo.dispose();
    this.limbGeo.dispose();
    this.armorMat.dispose();
    this.glowMat.dispose();
    this.boxInst.dispose();
    this.limbInst.dispose();
    this.headInst.dispose();
    this.glowInst.dispose();
  }

  private flushInstances(): void {
    let nBox = 0;
    let nLimb = 0;
    let nHead = 0;
    let nGlow = 0;
    const write = (inst: THREE.InstancedMesh, idx: number, bIdx: number, slot: RagdollSlot, shrink: number, hex: number, lx = 0, ly = 0, lz = 0, kx = 1, ky = 1, kz = 1, brightness = 1) => {
      const b = slot.rig.bodies[bIdx];
      const centre = slot.rig.bodies[B.PELVIS].pos;
      const [sx, sy, sz] = LIMB_DIMS[bIdx];
      this.tmpPos.copy(b.pos);
      if (shrink !== 1) this.tmpPos.sub(centre).multiplyScalar(shrink).add(centre);
      if (lx || ly || lz) {
        this.tmpOff.set(lx * sx * shrink, ly * sy * shrink, lz * sz * shrink).applyQuaternion(b.quat);
        this.tmpPos.add(this.tmpOff);
      }
      this.tmpScale.set(sx * shrink * kx, sy * shrink * ky, sz * shrink * kz);
      this.tmpMat.compose(this.tmpPos, b.quat, this.tmpScale);
      inst.setMatrixAt(idx, this.tmpMat);
      this.tmpCol.setHex(hex).multiplyScalar(brightness);
      inst.setColorAt(idx, this.tmpCol);
    };

    for (const slot of this.slots) {
      if (!slot.active) continue;
      const shrink = Math.min(1, Math.max(0.02, slot.life));
      const glowFade = Math.max(0.05, 1.35 * (slot.life / RAGDOLL_LIFE));
      for (const bi of BOX_BODIES) {
        write(this.boxInst, nBox++, bi, slot, shrink, ARMOR_SET.has(bi) ? slot.plateHex : DARK_HEX);
      }
      // Chest backpack
      write(this.boxInst, nBox++, B.CHEST, slot, shrink, slot.trimHex, 0, 0.05, 0.56, 0.56, 0.72, 0.34);
      // Tapered arm/leg cylinders
      for (const li of LIMB_BODIES) {
        write(this.limbInst, nLimb++, li, slot, shrink, ARMOR_SET.has(li) ? slot.plateHex : li === B.SHIN_L || li === B.SHIN_R ? slot.trimHex : DARK_HEX);
      }
      // Helmet shell
      write(this.headInst, nHead++, B.HEAD, slot, shrink, slot.plateHex);
      // Glowing visor band + uplink spine LED bar
      write(this.glowInst, nGlow++, B.HEAD, slot, shrink, slot.lightHex, 0, 0.04, -0.38, 0.84, 0.24, 0.34, glowFade);
      write(this.glowInst, nGlow++, B.CHEST, slot, shrink, slot.lightHex, 0, 0.05, 0.75, 0.14, 0.58, 0.08, glowFade);
    }

    const sync = (m: THREE.InstancedMesh, n: number) => {
      m.count = n;
      m.visible = n > 0;
      if (n > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    };
    sync(this.boxInst, nBox);
    sync(this.limbInst, nLimb);
    sync(this.headInst, nHead);
    sync(this.glowInst, nGlow);
  }
}
