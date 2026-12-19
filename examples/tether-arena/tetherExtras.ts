/**
 * TETHER-inspired gameplay extras for Fresnel's WebGPU `examples/tether-arena/`:
 *
 * 1. **Assault Shield Generators (`ArenaGenerators`)** — One generator core per team
 *    protecting their base lanes. Destroying an enemy generator triggers a 14 s blackout
 *    that slows their Engineer auto-sentries by 2.2× and bleeds 12 tickets from the enemy team.
 * 2. **Hover-Bike Runner (`ArenaHoverBike`)** — Twin-nacelle hovering vehicle parked on the
 *    central basin approach. Press `V` near it to mount/dismount and carve across the arena
 *    at 22 m/s with spring-damped hover bobbing and banking.
 */
import * as THREE from 'three/webgpu';

export interface GeneratorState {
  readonly team: 0 | 1;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly maxHp: number;
  hp: number;
  offlineTimer: number;
  readonly root: THREE.Group;
  readonly coreMat: THREE.MeshStandardMaterial;
  readonly ring: THREE.Mesh;
  readonly ringMat: THREE.MeshStandardMaterial;
  readonly barFill: THREE.Mesh;
}

const GEN_MAX_HP = 260;
const GEN_OFFLINE_SEC = 14;
const GEN_HIT_RADIUS = 2.0;

export class ArenaGenerators {
  readonly items: GeneratorState[];
  private readonly onEvent?: (team: 0 | 1, msg: string) => void;

  constructor(
    scene: THREE.Scene,
    surfaceHeight: (x: number, z: number) => number,
    onEvent?: (team: 0 | 1, msg: string) => void,
  ) {
    this.onEvent = onEvent;
    const specs: Array<[0 | 1, string, number, number, number]> = [
      [0, 'UNION GEN', -45, 0, 0x38e8ff],
      [1, 'COMPANY GEN', 45, 0, 0xff5c6c],
    ];
    this.items = specs.map(([team, label, x, z, color]) => {
      const y = surfaceHeight(x, z);
      const root = new THREE.Group();
      root.position.set(x, y, z);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.65, 1.95, 0.7, 10),
        new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.65, metalness: 0.55 }),
      );
      base.position.y = 0.35;
      base.castShadow = true;
      base.receiveShadow = true;
      root.add(base);

      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        emissive: color,
        emissiveIntensity: 3.2,
        roughness: 0.25,
        metalness: 0.2,
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 1), coreMat);
      core.position.y = 2.25;
      core.castShadow = true;
      root.add(core);

      const ringMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 2.2,
        roughness: 0.3,
        metalness: 0.6,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.12, 8, 28), ringMat);
      ring.position.y = 2.25;
      root.add(ring);

      // World-space floating HP bar above the core
      const barBg = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.18, 0.12),
        new THREE.MeshBasicMaterial({ color: 0x0f172a }),
      );
      barBg.position.y = 3.85;
      const barFill = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 0.12, 0.15),
        new THREE.MeshBasicMaterial({ color }),
      );
      barFill.position.y = 3.85;
      root.add(barBg, barFill);

      scene.add(root);
      return { team, label, x, z, y, maxHp: GEN_MAX_HP, hp: GEN_MAX_HP, offlineTimer: 0, root, coreMat, ring, ringMat, barFill };
    });
  }

  isOffline(team: 0 | 1): boolean {
    return this.items[team].offlineTimer > 0;
  }

  /** Hit-test a ray segment against enemy generators. Returns true if an enemy generator absorbed the hit. */
  damageAlongRay(
    team: 0 | 1,
    ox: number,
    oy: number,
    oz: number,
    ex: number,
    ey: number,
    ez: number,
    damage: number,
  ): GeneratorState | null {
    const dx = ex - ox;
    const dy = ey - oy;
    const dz = ez - oz;
    const lenSq = dx * dx + dy * dy + dz * dz || 1;
    for (const g of this.items) {
      if (g.team === team || g.offlineTimer > 0) continue;
      const cx = g.x;
      const cy = g.y + 2.2;
      const cz = g.z;
      const t = THREE.MathUtils.clamp(((cx - ox) * dx + (cy - oy) * dy + (cz - oz) * dz) / lenSq, 0, 1);
      const px = ox + dx * t - cx;
      const py = oy + dy * t - cy;
      const pz = oz + dz * t - cz;
      if (px * px + py * py + pz * pz <= GEN_HIT_RADIUS * GEN_HIT_RADIUS) {
        this.applyDamage(g, damage);
        return g;
      }
    }
    return null;
  }

  /** Splash-damage any enemy generator within `radius`. */
  damageRadius(team: 0 | 1, x: number, y: number, z: number, radius: number, damage: number): void {
    const r = radius + GEN_HIT_RADIUS;
    for (const g of this.items) {
      if (g.team === team || g.offlineTimer > 0) continue;
      const d = Math.hypot(g.x - x, g.y + 2.2 - y, g.z - z);
      if (d <= r) this.applyDamage(g, damage * (1 - d / (r + 1)));
    }
  }

  private applyDamage(g: GeneratorState, amount: number): void {
    if (g.offlineTimer > 0) return;
    g.hp = Math.max(0, g.hp - amount);
    if (g.hp <= 0) {
      g.offlineTimer = GEN_OFFLINE_SEC;
      this.onEvent?.(g.team, `${g.label} OFFLINE — enemy turrets slowed 14s!`);
    }
  }

  reset(): void {
    for (const g of this.items) {
      g.hp = g.maxHp;
      g.offlineTimer = 0;
    }
  }

  update(dt: number, simTime: number, camX: number, camZ: number): void {
    for (const g of this.items) {
      if (g.offlineTimer > 0) {
        g.offlineTimer = Math.max(0, g.offlineTimer - dt);
        if (g.offlineTimer === 0) {
          g.hp = g.maxHp;
          this.onEvent?.(g.team, `${g.label} BACK ONLINE`);
        }
      }
      const online = g.offlineTimer <= 0;
      const pulse = online ? 2.4 + Math.sin(simTime * 5 + g.team) * 0.8 : 0.25 + (Math.sin(simTime * 14) > 0 ? 0.9 : 0);
      g.coreMat.emissiveIntensity = pulse;
      g.ringMat.emissiveIntensity = online ? 1.8 : 0.2;
      g.ring.rotation.y += dt * (online ? 1.6 : 0.2);
      g.ring.rotation.x = Math.sin(simTime * 1.4 + g.team) * 0.35;

      const frac = online ? g.hp / g.maxHp : 1 - g.offlineTimer / GEN_OFFLINE_SEC;
      g.barFill.scale.x = Math.max(0.02, frac);
      g.barFill.position.x = -(1 - Math.max(0.02, frac)) * 1.15;
      g.barFill.lookAt(camX, g.y + 3.85, camZ);
    }
  }
}

export class ArenaHoverBike {
  readonly root = new THREE.Group();
  x: number;
  y: number;
  z: number;
  yaw = Math.PI * 0.5;
  speed = 0;
  mounted = false;
  private bank = 0;
  private readonly glowMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, private readonly surfaceHeight: (x: number, z: number) => number, x = 0, z = -14) {
    this.x = x;
    this.z = z;
    this.y = surfaceHeight(x, z) + 0.9;

    const hullMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3, metalness: 0.6 });
    this.glowMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38e8ff, emissiveIntensity: 3.4 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 2.75), hullMat);
    chassis.castShadow = true;
    this.root.add(chassis);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.28, 1.1), trimMat);
    canopy.position.set(0, 0.28, 0.25);
    this.root.add(canopy);

    for (const side of [-0.62, 0.62]) {
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 2.25), trimMat);
      nacelle.position.set(side, -0.05, 0.15);
      nacelle.castShadow = true;
      this.root.add(nacelle);
      const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 10), this.glowMat);
      thruster.rotation.x = Math.PI * 0.5;
      thruster.position.set(side, -0.05, -1.04);
      this.root.add(thruster);
    }

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.08, 12), this.glowMat);
    pad.position.y = -0.32;
    this.root.add(pad);

    this.root.position.set(this.x, this.y, this.z);
    scene.add(this.root);
  }

  near(px: number, pz: number): boolean {
    return Math.hypot(px - this.x, pz - this.z) < 4.2;
  }

  reset(x = 0, z = -14): void {
    this.x = x;
    this.z = z;
    this.y = this.surfaceHeight(x, z) + 0.9;
    this.yaw = Math.PI * 0.5;
    this.speed = 0;
    this.bank = 0;
    this.mounted = false;
  }

  /** Step hover physics. While mounted, moves along player look yaw with smooth banking. */
  update(dt: number, simTime: number, steer: number, throttle: number, lookYaw: number): void {
    if (this.mounted) {
      const targetSpd = throttle * 22;
      this.speed += (targetSpd - this.speed) * Math.min(1, dt * 6.5);
      const dyaw = Math.atan2(Math.sin(lookYaw + Math.PI - this.yaw), Math.cos(lookYaw + Math.PI - this.yaw));
      this.yaw += dyaw * Math.min(1, dt * 7.5);
      this.x += Math.sin(this.yaw) * this.speed * dt;
      this.z += Math.cos(this.yaw) * this.speed * dt;
      // Keep inside arena bounds
      this.x = THREE.MathUtils.clamp(this.x, -80, 80);
      this.z = THREE.MathUtils.clamp(this.z, -49, 49);
      const targetBank = THREE.MathUtils.clamp(-steer * 0.36 - dyaw * 0.25, -0.42, 0.42);
      this.bank += (targetBank - this.bank) * Math.min(1, dt * 8);
      this.glowMat.emissiveIntensity = 2.8 + Math.abs(throttle) * 2.4;
    } else {
      this.speed *= Math.max(0, 1 - dt * 5);
      this.bank *= Math.max(0, 1 - dt * 6);
      this.glowMat.emissiveIntensity = 2.0 + Math.sin(simTime * 4) * 0.5;
    }

    const groundY = this.surfaceHeight(this.x, this.z) + 0.92 + Math.sin(simTime * 3.8) * 0.12;
    this.y += (groundY - this.y) * Math.min(1, dt * 9);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.set(0, this.yaw, this.bank);
  }
}
