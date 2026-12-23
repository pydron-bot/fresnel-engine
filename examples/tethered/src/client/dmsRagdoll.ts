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
  readonly group: THREE.Group;
  readonly meshes: THREE.Object3D[];
  readonly armorMat: THREE.MeshStandardMaterial;
  readonly trimMat: THREE.MeshStandardMaterial;
  readonly visorMat: THREE.MeshStandardMaterial;
  active: boolean;
  life: number;
}

export class TetherDmsRagdollPool {
  private readonly slots: RagdollSlot[] = [];
  private readonly scene: THREE.Scene;
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly headGeo = new THREE.SphereGeometry(0.54, 12, 10);
  private readonly visorBandGeo = new THREE.BoxGeometry(0.84, 0.24, 0.34);
  private readonly limbGeo = new THREE.CylinderGeometry(0.46, 0.38, 1.0, 8);
  private readonly darkMat = new THREE.MeshStandardMaterial({ color: 0x1b212a, roughness: 0.62, metalness: 0.5 });
  private readonly tmpImp = new THREE.Vector3();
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
    for (let s = 0; s < count; s++) {
      const rig = new ArticulatedHumanoid();
      const dms = new DmsSupervisor(rig);
      const group = new THREE.Group();
      group.visible = false;
      const armorMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.42, metalness: 0.58 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2f52, roughness: 0.5, metalness: 0.55 });
      const visorMat = new THREE.MeshStandardMaterial({
        color: 0x93c5fd,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.4,
        roughness: 0.22,
        metalness: 0.2,
      });
      const meshes: THREE.Object3D[] = [];
      for (let i = 0; i < B.COUNT; i++) {
        const isArmor = i === B.PELVIS || i === B.CHEST || i === B.THIGH_L || i === B.THIGH_R || i === B.UPPER_ARM_L || i === B.UPPER_ARM_R || i === B.CLAVICLE_L || i === B.CLAVICLE_R;
        const isLimb = i === B.UPPER_ARM_L || i === B.LOWER_ARM_L || i === B.UPPER_ARM_R || i === B.LOWER_ARM_R || i === B.THIGH_L || i === B.SHIN_L || i === B.THIGH_R || i === B.SHIN_R;
        let obj: THREE.Object3D;
        if (i === B.HEAD) {
          // Layered exo-frame helmet with glowing faction visor band.
          const headG = new THREE.Group();
          const shell = new THREE.Mesh(this.headGeo, armorMat);
          const visor = new THREE.Mesh(this.visorBandGeo, visorMat);
          visor.position.set(0, 0.04, -0.38);
          shell.castShadow = true;
          headG.add(shell, visor);
          obj = headG;
        } else if (i === B.CHEST) {
          // Angular chest armor + fading uplink spine LED bar on the back.
          const chestG = new THREE.Group();
          const torso = new THREE.Mesh(this.unitBox, armorMat);
          const pack = new THREE.Mesh(this.unitBox, trimMat);
          pack.scale.set(0.56, 0.72, 0.34);
          pack.position.set(0, 0.05, 0.56);
          const spine = new THREE.Mesh(this.unitBox, visorMat);
          spine.scale.set(0.14, 0.58, 0.08);
          spine.position.set(0, 0.05, 0.75);
          torso.castShadow = true;
          chestG.add(torso, pack, spine);
          obj = chestG;
        } else {
          const geo = isLimb ? this.limbGeo : this.unitBox;
          const m = new THREE.Mesh(geo, isArmor ? armorMat : i === B.SHIN_L || i === B.SHIN_R ? trimMat : this.darkMat);
          m.castShadow = i === B.PELVIS || i === B.THIGH_L || i === B.THIGH_R;
          m.receiveShadow = true;
          obj = m;
        }
        const [sx, sy, sz] = LIMB_DIMS[i];
        obj.scale.set(sx, sy, sz);
        group.add(obj);
        meshes.push(obj);
      }
      scene.add(group);
      this.slots.push({ rig, dms, group, meshes, armorMat, trimMat, visorMat, active: false, life: 0 });
    }
  }

  /** Spawn a physical DMS ragdoll at the eliminated combat frame's exact pose & velocity. */
  spawn(victim: Player, killerPos?: { x: number; y: number; z: number } | null, weaponKey?: string | number): void {
    const slot = this.slots[this.nextSlot % this.slots.length];
    this.nextSlot++;
    const tc = TEAM_COLORS[victim.team] ?? TEAM_COLORS[0];
    slot.armorMat.color.setHex(tc.plate);
    slot.trimMat.color.setHex(tc.trim);
    slot.visorMat.color.setHex(tc.light);
    slot.visorMat.emissive.setHex(tc.light);
    slot.visorMat.emissiveIntensity = 1.6;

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
    slot.group.visible = true;
    this.syncSlot(slot, 1);
  }

  update(dt: number): void {
    const stepDt = Math.min(1 / 30, Math.max(0.001, dt));
    for (let s = 0; s < this.slots.length; s++) {
      const slot = this.slots[s];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }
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
      slot.visorMat.emissiveIntensity = Math.max(0, 1.6 * (slot.life / RAGDOLL_LIFE));
      this.syncSlot(slot, Math.min(1, Math.max(0.02, slot.life)));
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
      slot.trimMat.dispose();
      slot.visorMat.dispose();
    }
    this.unitBox.dispose();
    this.headGeo.dispose();
    this.visorBandGeo.dispose();
    this.limbGeo.dispose();
    this.darkMat.dispose();
  }

  /** `shrink` scales every part towards the pelvis (the group sits at the world's origin, so it can't be scaled). */
  private syncSlot(slot: RagdollSlot, shrink: number): void {
    const centre = slot.rig.bodies[B.PELVIS].pos;
    for (let i = 0; i < B.COUNT; i++) {
      const b = slot.rig.bodies[i];
      const m = slot.meshes[i];
      m.position.copy(b.pos);
      if (shrink !== 1) m.position.sub(centre).multiplyScalar(shrink).add(centre);
      const [sx, sy, sz] = LIMB_DIMS[i];
      m.scale.set(sx * shrink, sy * shrink, sz * shrink);
      m.quaternion.copy(b.quat);
    }
  }
}
