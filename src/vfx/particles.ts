/**
 * Pooled GPU-Instanced Camera-Billboarded Soft Particle & VFX System (`ParticleSystem`)
 * for Fresnel Engine (`v3.0.1`):
 *  - Renders hundreds of live particles in at most 2 draw calls (1 soft-smoke cloud + 1 additive-glow orb)
 *  - True GPU spherical camera-billboarding on 2-triangle quads (10× fewer vertices than icosahedrons!)
 *  - Procedural multi-puff soft Gaussian smoke texture & radial glow texture (zero blocky hexagons/squares!)
 *  - Per-instance smooth fade-in / fade-out alpha (`aAlpha`) & spin (`aSpin`) with zero per-frame allocations
 */
import * as THREE from 'three';

export interface ParticleEmitOptions {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  gravity?: number;
  drag?: number;
  life?: number;
  sizeStart?: number;
  sizeEnd?: number;
  colorStart?: number;
  colorEnd?: number;
  additive?: boolean;
}

export interface ParticleBurstOptions {
  x: number;
  y: number;
  z: number;
  count: number;
  speedMin?: number;
  speedMax?: number;
  upBias?: number;
  gravity?: number;
  drag?: number;
  lifeMin?: number;
  lifeMax?: number;
  sizeStart?: number;
  sizeEnd?: number;
  colorStart?: number;
  colorEnd?: number;
  additive?: boolean;
}

let cachedSmokeTex: THREE.CanvasTexture | null = null;
let cachedGlowTex: THREE.CanvasTexture | null = null;

/** Procedural soft multi-lobe wispy smoke puff texture (feathered to 0 at edges — zero hard edges!). */
export function getSoftSmokeTexture(): THREE.CanvasTexture | null {
  if (cachedSmokeTex) return cachedSmokeTex;
  if (typeof document === 'undefined') return null;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, S, S);
  // 5 overlapping soft radial lobes create an organic billowing cloud puff
  const lobes: [number, number, number, number][] = [
    [64, 64, 54, 0.52],
    [48, 56, 36, 0.34],
    [80, 58, 34, 0.32],
    [58, 76, 34, 0.30],
    [72, 46, 30, 0.28],
  ];
  for (const [cx, cy, r, a] of lobes) {
    const grad = g.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(0.45, `rgba(248,250,255,${a * 0.55})`);
    grad.addColorStop(0.8, `rgba(235,240,250,${a * 0.14})`);
    grad.addColorStop(1, 'rgba(235,240,250,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  cachedSmokeTex = new THREE.CanvasTexture(c);
  cachedSmokeTex.colorSpace = THREE.SRGBColorSpace;
  cachedSmokeTex.needsUpdate = true;
  return cachedSmokeTex;
}

/** Procedural soft hot radial glow orb texture for flames, sparks, water droplets & energy bursts. */
export function getSoftGlowTexture(): THREE.CanvasTexture | null {
  if (cachedGlowTex) return cachedGlowTex;
  if (typeof document === 'undefined') return null;
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  cachedGlowTex = new THREE.CanvasTexture(c);
  cachedGlowTex.colorSpace = THREE.SRGBColorSpace;
  cachedGlowTex.needsUpdate = true;
  return cachedGlowTex;
}

interface Slot {
  alive: boolean;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  gravity: number;
  drag: number;
  sizeStart: number;
  sizeEnd: number;
  spin: number;
  spinSpeed: number;
  r0: number; g0: number; b0: number;
  r1: number; g1: number; b1: number;
}

class ParticleBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: Slot[];
  private readonly posSizeArr: Float32Array;
  private readonly colAlphaArr: Float32Array;
  private readonly spinArr: Float32Array;
  private readonly posSizeAttr: THREE.InstancedBufferAttribute;
  private readonly colAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly spinAttr: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private active = 0;
  private readonly col = new THREE.Color();

  constructor(maxCount: number, additive: boolean) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.posSizeArr = new Float32Array(maxCount * 4);
    this.colAlphaArr = new Float32Array(maxCount * 4);
    this.spinArr = new Float32Array(maxCount);
    this.posSizeAttr = new THREE.InstancedBufferAttribute(this.posSizeArr, 4).setUsage(THREE.DynamicDrawUsage);
    this.colAlphaAttr = new THREE.InstancedBufferAttribute(this.colAlphaArr, 4).setUsage(THREE.DynamicDrawUsage);
    this.spinAttr = new THREE.InstancedBufferAttribute(this.spinArr, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPosSize', this.posSizeAttr);
    geo.setAttribute('aColAlpha', this.colAlphaAttr);
    geo.setAttribute('aSpin', this.spinAttr);

    const tex = additive ? getSoftGlowTexture() : getSoftSmokeTexture();
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        tMap: { value: tex },
        uHasMap: { value: tex ? 1 : 0 },
        uOpacity: { value: additive ? 0.90 : 0.62 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPosSize;
        attribute vec4 aColAlpha;
        attribute float aSpin;
        varying vec2 vUv;
        varying vec4 vColAlpha;
        void main() {
          vUv = uv;
          vColAlpha = aColAlpha;
          float c = cos(aSpin);
          float s = sin(aSpin);
          vec2 rot = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aPosSize.w;
          vec4 mvCenter = modelViewMatrix * vec4(aPosSize.xyz, 1.0);
          mvCenter.xy += rot;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap;
        uniform float uHasMap;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec4 vColAlpha;
        void main() {
          float shape = 1.0;
          if (uHasMap > 0.5) {
            shape = texture2D(tMap, vUv).a;
          } else {
            float d = length(vUv - 0.5) * 2.0;
            shape = smoothstep(1.0, 0.15, d);
          }
          float a = shape * vColAlpha.a * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColAlpha.rgb, a);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    this.slots = Array.from({ length: maxCount }, () => ({
      alive: false, age: 0, life: 1,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      gravity: 0, drag: 1, sizeStart: 0.2, sizeEnd: 0.5,
      spin: 0, spinSpeed: 0,
      r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1,
    }));
  }

  emit(o: ParticleEmitOptions): void {
    const n = this.slots.length;
    let idx = this.cursor;
    for (let i = 0; i < n; i++) {
      const k = (this.cursor + i) % n;
      if (!this.slots[k].alive) { idx = k; break; }
    }
    this.cursor = (idx + 1) % n;
    const s = this.slots[idx];
    s.alive = true;
    s.age = 0;
    s.life = Math.max(0.04, o.life ?? 0.6);
    s.x = o.x; s.y = o.y; s.z = o.z;
    s.vx = o.vx ?? 0; s.vy = o.vy ?? 0; s.vz = o.vz ?? 0;
    s.gravity = o.gravity ?? -9.8;
    s.drag = o.drag ?? 1.5;
    s.sizeStart = o.sizeStart ?? 0.28;
    s.sizeEnd = o.sizeEnd ?? 0.04;
    s.spin = Math.random() * Math.PI * 2;
    s.spinSpeed = (Math.random() - 0.5) * 2.4;
    this.col.setHex(o.colorStart ?? 0xffffff);
    s.r0 = this.col.r; s.g0 = this.col.g; s.b0 = this.col.b;
    this.col.setHex(o.colorEnd ?? o.colorStart ?? 0xffffff);
    s.r1 = this.col.r; s.g1 = this.col.g; s.b1 = this.col.b;
  }

  update(dt: number, windX = 0, windZ = 0): number {
    let drawn = 0;
    const dampBase = Math.max(0.001, dt);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        continue;
      }
      const damp = Math.exp(-s.drag * dampBase);
      s.vx = (s.vx + windX * dt * 0.45) * damp;
      s.vy = (s.vy + s.gravity * dt) * damp;
      s.vz = (s.vz + windZ * dt * 0.45) * damp;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.spin += s.spinSpeed * dt;

      const t = s.age / s.life;
      const sz = Math.max(0.01, s.sizeStart + (s.sizeEnd - s.sizeStart) * t);
      // Soft ease-in over first 12% of life, smooth quadratic fade-out over the rest
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = (1 - t) * (1 - t * 0.55);
      const alpha = fadeIn * fadeOut;

      const i4 = drawn * 4;
      this.posSizeArr[i4] = s.x;
      this.posSizeArr[i4 + 1] = s.y;
      this.posSizeArr[i4 + 2] = s.z;
      this.posSizeArr[i4 + 3] = sz;

      this.colAlphaArr[i4] = s.r0 + (s.r1 - s.r0) * t;
      this.colAlphaArr[i4 + 1] = s.g0 + (s.g1 - s.g0) * t;
      this.colAlphaArr[i4 + 2] = s.b0 + (s.b1 - s.b0) * t;
      this.colAlphaArr[i4 + 3] = alpha;

      this.spinArr[drawn] = s.spin;
      drawn++;
    }
    this.active = drawn;
    this.mesh.count = drawn;
    if (drawn > 0) {
      this.posSizeAttr.needsUpdate = true;
      this.colAlphaAttr.needsUpdate = true;
      this.spinAttr.needsUpdate = true;
    }
    return drawn;
  }

  get count(): number {
    return this.active;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class ParticleSystem {
  private readonly soft: ParticleBatch;
  private readonly glow: ParticleBatch;

  constructor(scene: THREE.Scene, maxSoft = 512, maxGlow = 512) {
    this.soft = new ParticleBatch(maxSoft, false);
    this.glow = new ParticleBatch(maxGlow, true);
    this.soft.mesh.renderOrder = 3;
    this.glow.mesh.renderOrder = 4;
    scene.add(this.soft.mesh, this.glow.mesh);
  }

  get activeCount(): number {
    return this.soft.count + this.glow.count;
  }

  emit(opts: ParticleEmitOptions): void {
    if (opts.additive) this.glow.emit(opts);
    else this.soft.emit(opts);
  }

  burst(opts: ParticleBurstOptions): void {
    const sMin = opts.speedMin ?? 1.5;
    const sMax = opts.speedMax ?? 6.5;
    const up = opts.upBias ?? 2.5;
    const lMin = opts.lifeMin ?? 0.35;
    const lMax = opts.lifeMax ?? 0.9;
    for (let i = 0; i < opts.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = sMin + Math.random() * (sMax - sMin);
      this.emit({
        x: opts.x + (Math.random() - 0.5) * 0.25,
        y: opts.y + (Math.random() - 0.5) * 0.2,
        z: opts.z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * spd,
        vy: up * (0.4 + Math.random() * 0.8),
        vz: Math.sin(a) * spd,
        gravity: opts.gravity ?? -9.0,
        drag: opts.drag ?? 1.8,
        life: lMin + Math.random() * (lMax - lMin),
        sizeStart: opts.sizeStart ?? 0.42,
        sizeEnd: opts.sizeEnd ?? 0.08,
        colorStart: opts.colorStart,
        colorEnd: opts.colorEnd,
        additive: opts.additive,
      });
    }
  }

  /** Soft billowing rubber/dust tire smoke plume behind drifting or fast wheels. */
  emitTireSmoke(x: number, y: number, z: number, vx: number, vz: number, drifting = false): void {
    this.soft.emit({
      x: x + (Math.random() - 0.5) * 0.3,
      y: y + 0.16,
      z: z + (Math.random() - 0.5) * 0.3,
      vx: -vx * 0.12 + (Math.random() - 0.5) * 1.1,
      vy: 0.75 + Math.random() * 0.95,
      vz: -vz * 0.12 + (Math.random() - 0.5) * 1.1,
      gravity: 0.32,
      drag: 2.3,
      life: drifting ? 0.95 : 0.60,
      sizeStart: drifting ? 0.55 : 0.36,
      sizeEnd: drifting ? 2.15 : 1.35,
      colorStart: drifting ? 0xdde3eb : 0xc4ccd8,
      colorEnd: 0x7b8798,
    });
  }

  /** Glowing additive nitro/afterburner exhaust jet. */
  emitNitroFlame(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    this.glow.emit({
      x: x + (Math.random() - 0.5) * 0.08,
      y: y + (Math.random() - 0.5) * 0.06,
      z: z + (Math.random() - 0.5) * 0.08,
      vx: -dirX * (4.2 + Math.random() * 2.4) + (Math.random() - 0.5) * 0.6,
      vy: 0.15 + Math.random() * 0.4,
      vz: -dirZ * (4.2 + Math.random() * 2.4) + (Math.random() - 0.5) * 0.6,
      gravity: 0.4,
      drag: 3.4,
      life: 0.22 + Math.random() * 0.1,
      sizeStart: 0.48,
      sizeEnd: 0.06,
      colorStart: 0x72f0ff,
      colorEnd: 0xff5a2a,
    });
  }

  /** Soft wake spray behind boats or splashing tires. */
  emitWaterSpray(x: number, y: number, z: number, vx: number, vz: number): void {
    this.soft.emit({
      x: x + (Math.random() - 0.5) * 0.4,
      y: y + 0.1,
      z: z + (Math.random() - 0.5) * 0.4,
      vx: vx * 0.2 + (Math.random() - 0.5) * 2.0,
      vy: 1.4 + Math.random() * 1.8,
      vz: vz * 0.2 + (Math.random() - 0.5) * 2.0,
      gravity: -7.5,
      drag: 1.4,
      life: 0.52 + Math.random() * 0.24,
      sizeStart: 0.34,
      sizeEnd: 0.92,
      colorStart: 0xeaf6ff,
      colorEnd: 0x9fc8e8,
    });
  }

  update(dt: number, windX = 0, windZ = 0): void {
    this.soft.update(dt, windX, windZ);
    this.glow.update(dt, windX, windZ);
  }

  dispose(): void {
    this.soft.dispose();
    this.glow.dispose();
  }
}
