/**
 * Fresnel DMS Elimination Ragdolls for TETHER (`examples/tethered/src/client/dmsRagdoll.ts`):
 *
 * Replaces static disappearing corpses on eliminations with real 21-body XPBD `ArticulatedHumanoid`
 * ragdolls powered by Fresnel Engine's `DmsSupervisor`, strictly capped to `MAX_RAGDOLLS = 4`
 * pooled slots so 8v8 matches stay fast even on mobile.
 *
 * Pure `three` (WebGL-friendly, zero `three/webgpu` dependency).
 */
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY, ArticulatedHumanoid } from '../../../../src/physics/articulatedBody';
import { DmsSupervisor } from '../../../../src/physics/dmsSupervisor';
import { TEAM_COLORS } from './models.ts';
import type { Player } from '../sim/world.ts';

const B = ARTICULATED_BODY;
const MAX_RAGDOLLS = 4;
const RAGDOLL_LIFE = 6.5;

const LIMB_DIMS: readonly [number, number, number][] = [
  [0.28, 0.16, 0.18], // pelvis
  [0.24, 0.20, 0.16], // spine
  [0.34, 0.28, 0.22], // chest
  [0.10, 0.10, 0.10], // neck
  [0.21, 0.24, 0.22], // head
  [0.10, 0.28, 0.10], // upperArmL
  [0.085, 0.25, 0.085], // lowerArmL
  [0.10, 0.28, 0.10], // upperArmR
  [0.085, 0.25, 0.085], // lowerArmR
  [0.145, 0.42, 0.145], // thighL
  [0.11, 0.40, 0.11], // shinL
  [0.10, 0.085, 0.22], // footL
  [0.145, 0.42, 0.145], // thighR
  [0.11, 0.40, 0.11], // shinR
  [0.10, 0.085, 0.22], // footR
  [0.075, 0.09, 0.075], // handL
  [0.075, 0.09, 0.075], // handR
  [0.09, 0.055, 0.08], // toeL
  [0.09, 0.055, 0.08], // toeR
  [0.09, 0.07, 0.09], // clavicleL
  [0.09, 0.07, 0.09], // clavicleR
];

interface RagdollSlot {
  readonly rig: ArticulatedHumanoid;
  readonly dms: DmsSupervisor;
  readonly group: THREE.Group;
  readonly meshes: THREE.Mesh[];
  readonly armorMat: THREE.MeshStandardMaterial;
  readonly visorMat: THREE.MeshStandardMaterial;
  active: boolean;
  life: number;
  floorY: number;
}

export class TetherDmsRagdollPool {
  private readonly slots: RagdollSlot[] = [];
  private readonly scene: THREE.Scene;
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x1b212a, roughness: 0.65, metalness: 0.45 });
  private readonly tmpImp = new THREE.Vector3();
  private readonly tmpEnv = { heightAt: (_x: number, _z: number) => 0 };
  private nextSlot = 0;

  constructor(scene: THREE.Scene, private readonly getHeight: (x: number, z: number) => number) {
    this.scene = scene;
    for (let s = 0; s < MAX_RAGDOLLS; s++) {
      const rig = new ArticulatedHumanoid();
      const dms = new DmsSupervisor(rig);
      const group = new THREE.Group();
      group.visible = false;
      const armorMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.42, metalness: 0.55 });
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x93c5fd,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.4,
        roughness: 0.25,
        metalness: 0.2,
      });
      const meshes: THREE.Mesh[] = [];
      for (let i = 0; i < B.COUNT; i++) {
        const isArmor = i === B.PELVIS || i === B.CHEST || i === B.THIGH_L || i === B.THIGH_R || i === B.UPPER_ARM_L || i === B.UPPER_ARM_R || i === B.HEAD;
        const m = new THREE.Mesh(this.unitBox, i === B.HEAD ? visorMat : isArmor ? armorMat : this.darkMat);
        const [sx, sy, sz] = LIMB_DIMS[i];
        m.scale.set(sx, sy, sz);
        m.castShadow = i === B.CHEST || i === B.HEAD || i === B.PELVIS || i === B.THIGH_L || i === B.THIGH_R;
        m.receiveShadow = true;
        group.add(m);
        meshes.push(m);
      }
      scene.add(group);
      this.slots.push({ rig, dms, group, meshes, armorMat, visorMat, active: false, life: 0, floorY: 0 });
    }
  }

  /** Spawn a physical DMS ragdoll at the eliminated combat frame's exact pose & velocity. */
  spawn(victim: Player, killerPos?: { x: number; y: number; z: number } | null, weaponKey?: string | number): void {
    const slot = this.slots[this.nextSlot % this.slots.length];
    this.nextSlot++;
    const tc = TEAM_COLORS[victim.team] ?? TEAM_COLORS[0];
    slot.armorMat.color.setHex(tc.plate);
    slot.visorMat.color.setHex(tc.light);
    slot.visorMat.emissive.setHex(tc.light);
    slot.visorMat.emissiveIntensity = 1.6;

    const gy = this.getHeight(victim.pos.x, victim.pos.z);
    slot.floorY = Math.min(victim.pos.y, gy);
    slot.rig.clearAllPins();
    slot.rig.resetStanding(victim.pos.x, Math.max(gy, victim.pos.y), victim.pos.z, victim.yaw);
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
    const isExplosive = wk.includes('hydra') || wk.includes('mortar') || wk.includes('grenade') || wk.includes('mine') || wk.includes('boom');
    const isHeavy = wk.includes('rail') || wk.includes('roadkill') || wk.includes('scatter');
    const impMag = isExplosive ? 95 : isHeavy ? 68 : 42;
    const upKick = isExplosive ? 38 : isHeavy ? 14 : 6;
    this.tmpImp.set(dx * impMag, upKick, dz * impMag);

    slot.dms.send('setCharacterHealth', { health: 0 }); // stay down after collapsing — never stand back up as a dead frame!
    slot.dms.send('bodyRelax', { duration: RAGDOLL_LIFE });
    slot.rig.applyImpulseAtBody(B.CHEST, this.tmpImp);
    slot.active = true;
    slot.life = RAGDOLL_LIFE;
    slot.group.visible = true;
    slot.group.scale.setScalar(1);
    this.syncSlot(slot);
  }

  update(dt: number): void {
    const stepDt = Math.min(1 / 30, Math.max(0.001, dt));
    this.tmpEnv.heightAt = this.getHeight;
    for (let s = 0; s < this.slots.length; s++) {
      const slot = this.slots[s];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
      slot.dms.step(stepDt, this.tmpEnv);
      slot.visorMat.emissiveIntensity = Math.max(0, 1.6 * (slot.life / RAGDOLL_LIFE));
      if (slot.life < 1.0) {
        slot.group.scale.setScalar(Math.max(0.02, slot.life));
      }
      this.syncSlot(slot);
    }
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
      slot.group.visible = false;
    }
  }

  dispose(): void {
    for (const slot of this.slots) {
      this.scene.remove(slot.group);
      slot.armorMat.dispose();
      slot.visorMat.dispose();
    }
    this.unitBox.dispose();
    this.darkMat.dispose();
  }

  private syncSlot(slot: RagdollSlot): void {
    for (let i = 0; i < B.COUNT; i++) {
      const b = slot.rig.bodies[i];
      const m = slot.meshes[i];
      m.position.copy(b.pos);
      m.quaternion.copy(b.quat);
    }
  }
}
