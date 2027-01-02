/**
 * Pooled GPU-Instanced Camera-Billboarded Soft Particle & VFX System (`ParticleSystem`)
 * for Fresnel Engine (`v3.0.1`):
 *  - Renders hundreds of live particles in at most 2 draw calls (1 soft-smoke cloud + 1 additive-glow orb)
 *  - True GPU spherical camera-billboarding on 2-triangle quads (10× fewer vertices than icosahedrons!)
 *  - Procedural multi-puff soft Gaussian smoke texture & radial glow texture (zero blocky hexagons/squares!)
 *  - Per-instance smooth fade-in / fade-out alpha (`aAlpha`) & spin (`aSpin`) with zero per-frame allocations
 *  - WebGPU/TSL: unlit `MeshBasicNodeMaterial`s; the billboard is built in `positionNode` from the camera's world
 *    right/up axes, reading the per-instance attributes directly so the per-frame uploads are honoured.
 *  - `PointSpriteCloud`: camera-facing round point sprites with a world-space size (WebGPU has no point size, so
 *    `THREE.Points` + `PointsMaterial.size` render 1 px dots there) for embers, snow and similar.
 */
import * as THREE from 'three/webgpu';
import { keepSceneVelocity } from '../webgpu/post/velocity';
import { registerPrewarmTextures } from '../webgpu/core/prewarmTextures';
import { declareTwinShape } from '../webgpu/core/twinShape';
import { attribute, cameraWorldMatrix, cos, Discard, float, Fn, length, positionGeometry, sin, smoothstep, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import {
  createHeadlightScatterUniforms,
  HEADLIGHT_SCATTER_MAX_ALPHA,
  headlightScatterNode,
  type HeadlightScatterCone,
  type HeadlightScatterUniforms,
} from '../webgpu/materials/roadExtras';
import { textureContext } from '../core/paper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/**
 * World-space camera-facing quad corner: `center + right·offset.x + up·offset.y` (view-plane aligned, like a
 * view-space offset), for use in a `positionNode` of an identity-transformed mesh.
 */
export function billboardCorner(center: N, offset: N): N {
  const right = (cameraWorldMatrix as N).element(0).xyz;
  const up = (cameraWorldMatrix as N).element(1).xyz;
  return center.add(right.mul(offset.x)).add(up.mul(offset.y));
}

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
  /** Linear colour (start and end), instead of the sRGB hexes. */
  rgb?: { r: number; g: number; b: number };
  /** Peak opacity multiplier (default 1). */
  alpha?: number;
  /** Spin speed, rad/s (default random ±1.2). */
  spinSpeed?: number;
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
  const g = textureContext(c);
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
  const g = textureContext(c);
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
  alpha: number;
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
  readonly scatter: HeadlightScatterUniforms | null;
  private cursor = 0;
  private active = 0;
  private readonly col = new THREE.Color();

  constructor(maxCount: number, additive: boolean, headlightCones = 0) {
    this.scatter = !additive && headlightCones > 0 ? createHeadlightScatterUniforms(headlightCones) : null;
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
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.name = additive ? 'particles (additive glow)' : 'particles (soft smoke)';
    registerPrewarmTextures(mat, tex);
    // v6.6.2: smoke and sparks leave the motion of what is behind them (motion blur / TAA smeared it).
    keepSceneVelocity(mat);
    mat.lights = false;
    mat.fog = false;
    const aPosSize = attribute<'vec4'>('aPosSize', 'vec4');
    const aColAlpha = attribute<'vec4'>('aColAlpha', 'vec4');
    const aSpin = attribute<'float'>('aSpin', 'float');
    const uOpacity = uniform(additive ? 0.90 : 0.62);
    const texNode = tex ? texture(tex) : null;
    mat.positionNode = Fn(() => {
      const c = cos(aSpin), sn = sin(aSpin);
      const p = positionGeometry;
      const rot = vec2(p.x.mul(c).sub(p.y.mul(sn)), p.x.mul(sn).add(p.y.mul(c))).mul(aPosSize.w);
      return billboardCorner(aPosSize.xyz, rot);
    })();
    mat.colorNode = Fn(() => {
      const shape = texNode ? texNode.sample(uv()).a : smoothstep(0.15, 1.0, float(1).sub(length(uv().sub(0.5)).mul(2.0)));
      const a = shape.mul(aColAlpha.w).mul(uOpacity);
      Discard(a.lessThan(0.004));
      if (!this.scatter) return vec4(aColAlpha.xyz, a);
      const lit = headlightScatterNode(aPosSize.xyz, this.scatter);
      const rgb = aColAlpha.xyz.add(lit.rgb.mul(0.85));
      const outA = a.mul(float(1).add(lit.boost.mul(0.65))).min(HEADLIGHT_SCATTER_MAX_ALPHA);
      return vec4(rgb, outA);
    })();
    const shapeSuffix = this.scatter ? `-hl${this.scatter.maxCones}` : '';
    if (texNode) declareTwinShape(mat, `particle-billboard-tex${shapeSuffix}`, { nodes: [texNode, uOpacity] });
    else declareTwinShape(mat, `particle-billboard-proc${shapeSuffix}`, { nodes: [uOpacity] });

    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    this.slots = Array.from({ length: maxCount }, () => ({
      alive: false, age: 0, life: 1,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      gravity: 0, drag: 1, sizeStart: 0.2, sizeEnd: 0.5,
      spin: 0, spinSpeed: 0, alpha: 1,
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
    s.spinSpeed = o.spinSpeed ?? (Math.random() - 0.5) * 2.4;
    s.alpha = o.alpha ?? 1;
    if (o.rgb) {
      s.r0 = s.r1 = o.rgb.r; s.g0 = s.g1 = o.rgb.g; s.b0 = s.b1 = o.rgb.b;
      return;
    }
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
      const alpha = fadeIn * fadeOut * s.alpha;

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

  constructor(scene: THREE.Scene, maxSoft = 512, maxGlow = 512, options?: { headlightCones?: number }) {
    this.soft = new ParticleBatch(maxSoft, false, options?.headlightCones ?? 0);
    this.glow = new ParticleBatch(maxGlow, true, 0);
    this.soft.mesh.renderOrder = 3;
    this.glow.mesh.renderOrder = 4;
    scene.add(this.soft.mesh, this.glow.mesh);
  }

  /** Brighten soft dust/smoke puffs inside up to `headlightCones` cones (no-op unless enabled in constructor). */
  setHeadlightCones(cones: readonly HeadlightScatterCone[], options?: { gain?: number; fog?: number }): void {
    this.soft.scatter?.setCones(cones, options);
  }

  get activeCount(): number {
    return this.soft.count + this.glow.count;
  }

  /** The two instanced batches (soft smoke, additive glow), e.g. for `GamePipeline.hideFromPrePass`. */
  get meshes(): THREE.InstancedMesh[] {
    return [this.soft.mesh, this.glow.mesh];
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

/** Options of {@link PointSpriteCloud}. */
export interface PointSpriteOptions {
  color?: THREE.ColorRepresentation;
  /** Sprite diameter in world metres (default 0.15). */
  size?: number;
  opacity?: number;
  additive?: boolean;
  /** Soft round falloff (default) or the procedural glow texture. */
  glow?: boolean;
}

/**
 * Camera-facing round point sprites with a world-space size, 1 instanced draw call. Write `positions` (xyz per
 * point) and call `commit()`; `count` limits how many are drawn. Replaces `THREE.Points` + `PointsMaterial.size`
 * (WebGPU draws points 1 px wide).
 */
export class PointSpriteCloud {
  readonly mesh: THREE.InstancedMesh;
  readonly positions: Float32Array;
  readonly material: THREE.MeshBasicNodeMaterial;
  /** Opacity multiplier (uniform; animate freely). */
  readonly opacity: THREE.UniformNode<'float', number>;
  readonly color: THREE.UniformNode<'color', THREE.Color>;
  readonly size: THREE.UniformNode<'float', number>;
  private readonly attr: THREE.InstancedBufferAttribute;

  constructor(maxCount: number, opts: PointSpriteOptions = {}) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.positions = new Float32Array(maxCount * 3);
    this.attr = new THREE.InstancedBufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSpritePos', this.attr);
    const opacity = uniform(opts.opacity ?? 1);
    const color = uniform(new THREE.Color(opts.color ?? 0xffffff));
    const size = uniform(opts.size ?? 0.15);
    this.opacity = opacity as unknown as PointSpriteCloud['opacity'];
    this.color = color as unknown as PointSpriteCloud['color'];
    this.size = size as unknown as PointSpriteCloud['size'];
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    keepSceneVelocity(mat);
    mat.name = 'point sprites';
    mat.lights = false;
    mat.fog = false;
    const aPos = attribute<'vec3'>('aSpritePos', 'vec3');
    mat.positionNode = billboardCorner(aPos, positionGeometry.xy.mul(size));
    const glowTex = opts.glow ? getSoftGlowTexture() : null;
    const glowNode = glowTex ? texture(glowTex) : null;
    mat.colorNode = Fn(() => {
      const shape = glowNode ? glowNode.sample(uv()).a : smoothstep(0.0, 0.85, float(1).sub(length(uv().sub(0.5)).mul(2.0)));
      const a = shape.mul(opacity);
      Discard(a.lessThan(0.004));
      return vec4(color, a);
    })();
    this.material = mat;
    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.count = maxCount;
    this.mesh.name = 'point sprites';
  }

  get count(): number {
    return this.mesh.count;
  }

  set count(n: number) {
    this.mesh.count = Math.max(0, Math.min(n, this.positions.length / 3));
  }

  /** Upload `positions` after writing them. */
  commit(): void {
    this.attr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
