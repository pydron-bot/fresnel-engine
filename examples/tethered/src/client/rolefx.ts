// Role visuals (roles.ts): Engineers' Sentry turrets and the Infiltrator's
// cloak. The renderer calls `update` once per drawn frame; one-off effects
// (pulse rings, Bulwark flashes, sentry tracers) are in render.ts `consume`.

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { SENTRY_HEAD, type Sentry, type World } from '../sim/world.ts';
import { createCloakMaterial, getArmorPbrMaps } from './materials.ts';
import { TEAM_COLORS, type FrameModel } from './models.ts';

interface SentryView {
  root: THREE.Group;
  head: THREE.Group;
  barrels: THREE.Group;
  light: THREE.MeshStandardMaterial;
  born: number;
  recoil: number;
}

export class RoleFx {
  private sentries = new Map<number, SentryView>();
  private alive = new Set<number>();
  private readonly uCloakTime = uniform(0);
  private dark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.55, roughness: 0.52 });
  private hazard = new THREE.MeshStandardMaterial({ color: 0xd9a400, metalness: 0.35, roughness: 0.58 });
  private barrel = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.78, roughness: 0.32 });
  private ventMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff7a22, emissiveIntensity: 0.9 });
  private teamPlates = TEAM_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c.plate, metalness: 0.52, roughness: 0.44 }));
  // Shared sentry geometries (zero allocation / zero leak across deployments).
  private legGeo = new THREE.BoxGeometry(0.08, 0.75, 0.08);
  private postGeo = new THREE.CylinderGeometry(0.09, 0.12, SENTRY_HEAD - 0.2, 10);
  private bodyGeo = new THREE.BoxGeometry(0.46, 0.3, 0.5);
  private cheekGeo = new THREE.BoxGeometry(0.05, 0.22, 0.38);
  private barrelGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.55, 8);
  private eyeGeo = new THREE.BoxGeometry(0.28, 0.06, 0.02);
  private ventGeo = new THREE.BoxGeometry(0.26, 0.04, 0.02);
  /** Cloak: custom TSL Fresnel optical-camo rim + scanline shimmer shader. */
  private cloakMat: THREE.MeshBasicNodeMaterial[];
  private cloaked = new WeakMap<FrameModel, number>();

  constructor(private scene: THREE.Scene) {
    const maps = getArmorPbrMaps();
    if (maps) {
      for (const m of [this.dark, this.hazard, ...this.teamPlates]) {
        m.bumpMap = maps.bumpMap;
        m.bumpScale = 0.015;
        m.roughnessMap = maps.roughnessMap;
      }
    }
    this.cloakMat = [createCloakMaterial(true, this.uCloakTime), createCloakMaterial(false, this.uCloakTime)];
  }

  /** Trigger barrel recoil kickback on a sentry shot. */
  recoil(id: number): void {
    const v = this.sentries.get(id);
    if (v) v.recoil = 1;
  }

  /** New match: drop every turret. */
  clear(): void {
    for (const v of this.sentries.values()) {
      this.scene.remove(v.root);
      v.light.dispose();
    }
    this.sentries.clear();
  }

  /** Shared cloak materials so the renderer can prewarm them at boot. */
  getCloakMaterials(): readonly THREE.MeshBasicNodeMaterial[] {
    return this.cloakMat;
  }

  /** Shared sentry materials so the renderer can prewarm them at boot (eliminates first-sentry compile stall). */
  getPrewarmMaterials(): readonly THREE.Material[] {
    return [this.dark, this.hazard, this.barrel, this.ventMat, ...this.teamPlates];
  }

  /** Restore any cloaked frame back to its uncloaked materials before pooling/reuse across matches. */
  resetCloak(frames: readonly (FrameModel | undefined)[]): void {
    for (const f of frames) {
      if (!f) continue;
      if ((this.cloaked.get(f) ?? 0) === 0) continue;
      this.cloaked.set(f, 0);
      f.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.userData.uncloaked) return;
        m.material = m.userData.uncloaked;
        m.castShadow = m.userData.castShadow;
        delete m.userData.uncloaked;
      });
    }
  }

  /** Dispose shared sentry and cloak GPU resources. */
  dispose(): void {
    this.clear();
    for (const g of [this.legGeo, this.postGeo, this.bodyGeo, this.cheekGeo, this.barrelGeo, this.eyeGeo, this.ventGeo]) g.dispose();
    for (const m of [this.dark, this.hazard, this.barrel, this.ventMat, ...this.teamPlates, ...this.cloakMat]) m.dispose();
  }

  /** `viewTeam`: the watching player's team (-1 spectating). */
  update(world: World, frames: (FrameModel | undefined)[], viewTeam: number, time: number, thermal = false): void {
    this.uCloakTime.value = time;
    // Turrets: add new ones, drop dead ones, aim the heads.
    const alive = this.alive;
    alive.clear();
    for (const s of world.sentries) {
      alive.add(s.id);
      let v = this.sentries.get(s.id);
      if (!v) {
        v = this.build(s, world.time);
        this.sentries.set(s.id, v);
        this.scene.add(v.root);
      }
      v.head.rotation.set(s.pitch, s.yaw, 0, 'YXZ');
      v.recoil = Math.max(0, v.recoil - 0.14);
      v.barrels.position.z = v.recoil * 0.1;
      // Unfolds over its first half second, then the light pulses (faster while tracking).
      const k = Math.min(1, (world.time - v.born) / 0.5);
      v.root.scale.set(1, 0.3 + 0.7 * k, 1);
      v.light.emissiveIntensity = s.target >= 0 ? 2.5 + Math.sin(time * 20) * 1.2 : 1.4 + Math.sin(time * 3) * 0.5;
    }
    for (const [id, v] of this.sentries) {
      if (alive.has(id)) continue;
      this.scene.remove(v.root);
      v.light.dispose();
      this.sentries.delete(id);
    }

    // Cloak: swap every mesh of a cloaked frame onto the glass skin (and back).
    for (const p of world.players) {
      const f = frames[p.id];
      if (!f) continue;
      const friend = viewTeam < 0 || viewTeam === p.team;
      const mode = p.alive && p.cloakT > 0 && !(thermal && !friend) ? (friend ? 1 : 2) : 0;
      if ((this.cloaked.get(f) ?? 0) === mode) continue;
      this.cloaked.set(f, mode);
      f.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (mode === 0) {
          if (m.userData.uncloaked) {
            m.material = m.userData.uncloaked;
            m.castShadow = m.userData.castShadow;
            delete m.userData.uncloaked;
          }
        } else {
          if (!m.userData.uncloaked) {
            m.userData.uncloaked = m.material;
            m.userData.castShadow = m.castShadow;
          }
          m.material = this.cloakMat[mode - 1];
          m.castShadow = false;
        }
      });
    }
  }

  private build(s: Sentry, now: number): SentryView {
    const team = TEAM_COLORS[s.team] ?? TEAM_COLORS[0];
    const plate = this.teamPlates[s.team] ?? this.teamPlates[0];
    const root = new THREE.Group();
    root.position.set(s.pos.x, s.pos.y, s.pos.z);
    // Tripod legs and a post.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(this.legGeo, this.dark);
      leg.position.set(Math.sin(a) * 0.32, 0.3, Math.cos(a) * 0.32);
      leg.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5);
      root.add(leg);
    }
    const post = new THREE.Mesh(this.postGeo, this.dark);
    post.position.y = (SENTRY_HEAD - 0.2) / 2;
    root.add(post);
    // The head: an armoured box with hazard cheeks, twin barrels and a team light.
    const head = new THREE.Group();
    head.position.y = SENTRY_HEAD;
    head.rotation.order = 'YXZ';
    const body = new THREE.Mesh(this.bodyGeo, plate);
    head.add(body);
    const barrels = new THREE.Group();
    head.add(barrels);
    for (const x of [-0.25, 0.25]) {
      const cheek = new THREE.Mesh(this.cheekGeo, this.hazard);
      cheek.position.x = x;
      head.add(cheek);
      const b = new THREE.Mesh(this.barrelGeo, this.barrel);
      b.rotation.x = Math.PI / 2;
      b.position.set(x * 0.35, -0.02, -0.45);
      barrels.add(b);
    }
    const vent = new THREE.Mesh(this.ventGeo, this.ventMat);
    vent.position.set(0, 0.04, 0.26);
    head.add(vent);
    const light = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: team.light, emissiveIntensity: 2 });
    const eye = new THREE.Mesh(this.eyeGeo, light);
    eye.position.set(0, 0.06, -0.26);
    head.add(eye);
    root.add(head);
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    return { root, head, barrels, light, born: now, recoil: 0 };
  }
}
