/**
 * Single-draw instanced rooster-tail spray sheets for moving vehicles and hulls in water (`WakeSpraySheet`).
 *
 * Renders thrown water sheets as velocity-aligned, camera-facing stretched arcs textured with a procedural
 * feathered fan of fine water streaks (no round polka-dot discs, no external assets, 0 draws when dry and
 * 1 draw while spray is active — within the 2-draw phone budget). Works identically on WebGPU and WebGL 2.
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, clamp, cross, float, Fn, length, max, mix, normalize, positionGeometry, texture, uniform, uv, vec3, vec4, Discard } from 'three/tsl';
import type { QualityTier } from '../../src/core/quality';
import { keepSceneVelocity } from '../../src/webgpu/post/velocity';
import { registerPrewarmTextures } from '../../src/webgpu/core/prewarmTextures';
import type { WakeSpray } from '../../src/webgpu/water/waterWakes';
import { textureContext } from '../../src/core/paper';

let cachedSheetTex: THREE.CanvasTexture | null = null;

/** Procedural feathered rooster-tail spray fan: dense root at u=0.05 fanning into fine streaks toward u=0.95. */
function getSpraySheetTexture(): THREE.CanvasTexture | null {
  if (cachedSheetTex) return cachedSheetTex;
  if (typeof document === 'undefined') return null;
  const W = 128;
  const H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = textureContext(c);
  if (!g) return null;
  g.clearRect(0, 0, W, H);

  // Soft translucent base sheet (fades smoothly to zero on all four borders).
  const base = g.createLinearGradient(0, 0, W, 0);
  base.addColorStop(0, 'rgba(255,255,255,0)');
  base.addColorStop(0.14, 'rgba(235,248,252,0.42)');
  base.addColorStop(0.45, 'rgba(242,250,255,0.28)');
  base.addColorStop(0.82, 'rgba(230,244,250,0.08)');
  base.addColorStop(1, 'rgba(230,244,250,0)');
  g.fillStyle = base;
  g.beginPath();
  g.moveTo(4, 32);
  g.quadraticCurveTo(44, 14, 124, 6);
  g.lineTo(124, 58);
  g.quadraticCurveTo(44, 50, 4, 32);
  g.closePath();
  g.fill();

  // Deterministic fanned streaks of water droplets & filaments.
  let seed = 4219;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 42; i++) {
    const spread = (rand() - 0.5) * 2;
    const x0 = 6 + rand() * 32;
    const x1 = x0 + 30 + rand() * 68;
    const y0 = 32 + spread * 5;
    const y1 = 32 + spread * (16 + rand() * 14);
    const width = 1.2 + rand() * 3.2;
    const alpha = (0.28 + rand() * 0.44) * (1 - Math.abs(spread) * 0.45);
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.18, `rgba(255,255,255,${alpha.toFixed(3)})`);
    grad.addColorStop(0.65, `rgba(240,250,255,${(alpha * 0.52).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(235,248,255,0)');
    g.strokeStyle = grad;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 3 * rand(), x1, y1);
    g.stroke();
  }

  // Soft vertical edge feather mask so streaks never clip against the quad top/bottom.
  g.globalCompositeOperation = 'destination-in';
  const vmask = g.createLinearGradient(0, 0, 0, H);
  vmask.addColorStop(0, 'rgba(255,255,255,0)');
  vmask.addColorStop(0.22, 'rgba(255,255,255,1)');
  vmask.addColorStop(0.78, 'rgba(255,255,255,1)');
  vmask.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = vmask;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';

  cachedSheetTex = new THREE.CanvasTexture(c);
  cachedSheetTex.colorSpace = THREE.SRGBColorSpace;
  cachedSheetTex.wrapS = cachedSheetTex.wrapT = THREE.ClampToEdgeWrapping;
  cachedSheetTex.needsUpdate = true;
  return cachedSheetTex;
}

interface SheetSlot {
  alive: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  sizeStart: number;
  sizeEnd: number;
  alpha: number;
}

export class WakeSpraySheet {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: SheetSlot[];
  private readonly posSizeArr: Float32Array;
  private readonly velLenArr: Float32Array;
  private readonly alphaArr: Float32Array;
  private readonly posSizeAttr: THREE.InstancedBufferAttribute;
  private readonly velLenAttr: THREE.InstancedBufferAttribute;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly uColor = uniform(new THREE.Vector3(0.92, 0.96, 0.98));
  private readonly uNight = uniform(0);
  private cursor = 0;

  constructor(scene: THREE.Scene, tier: QualityTier) {
    const cap = tier === 'phone' || tier === 'low' ? 72 : 160;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.posSizeArr = new Float32Array(cap * 4);
    this.velLenArr = new Float32Array(cap * 4);
    this.alphaArr = new Float32Array(cap);
    this.posSizeAttr = new THREE.InstancedBufferAttribute(this.posSizeArr, 4).setUsage(THREE.DynamicDrawUsage);
    this.velLenAttr = new THREE.InstancedBufferAttribute(this.velLenArr, 4).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPosSize', this.posSizeAttr);
    geo.setAttribute('aVelLen', this.velLenAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);

    const tex = getSpraySheetTexture();
    const texNode = tex ? texture(tex) : null;
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    mat.name = 'curbside-wake-spray-sheet';
    registerPrewarmTextures(mat, tex);
    mat.forceSinglePass = true;
    keepSceneVelocity(mat);
    mat.lights = false;
    mat.fog = false;

    const aPosSize = attribute<'vec4'>('aPosSize', 'vec4');
    const aVelLen = attribute<'vec4'>('aVelLen', 'vec4');
    const aAlpha = attribute<'float'>('aAlpha', 'float');
    const uCol = this.uColor;
    const uNight = this.uNight;

    // Velocity-aligned billboard: local +X stretches along flight vector, +Y faces perpendicular to camera ray.
    mat.positionNode = Fn(() => {
      const center = aPosSize.xyz;
      const width = aPosSize.w;
      const len = aVelLen.w;
      const dir = normalize(aVelLen.xyz.add(vec3(0, 0.001, 0)));
      const toCam = normalize(cameraPosition.sub(center));
      const sideRaw = cross(toCam, dir);
      const sideLen = length(sideRaw);
      const side = sideRaw.div(max(sideLen, 0.001));
      return center.add(dir.mul(positionGeometry.x.mul(len))).add(side.mul(positionGeometry.y.mul(width)));
    })();

    mat.colorNode = Fn(() => {
      const u = uv();
      const mask = texNode
        ? texNode.sample(u).a
        : float(1).sub(u.y.sub(0.5).abs().mul(2)).clamp(0, 1).mul(u.x.mul(float(1).sub(u.x)).mul(4).clamp(0, 1));
      const a = mask.mul(aAlpha).clamp(0, 0.85);
      Discard(a.lessThan(0.01));
      // Subtle cool water under-tone at the dense root so daytime spray reads cleanly over bright pale sand.
      const baseTint = mix(vec3(0.55, 0.78, 0.86), vec3(0.84, 0.92, 0.98), uNight);
      const tint = mix(baseTint, vec3(1, 1, 1), clamp(u.x.mul(1.05), 0, 1));
      return vec4(uCol.mul(tint), a);
    })();

    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.name = 'curbside-wake-spray';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 3;
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);

    this.slots = Array.from({ length: cap }, () => ({
      alive: false, age: 0, life: 0.4,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      sizeStart: 0.25, sizeEnd: 0.7, alpha: 0.5,
    }));
  }

  emit(s: WakeSpray): void {
    const n = this.slots.length;
    let idx = this.cursor;
    for (let i = 0; i < n; i++) {
      const k = (this.cursor + i) % n;
      if (!this.slots[k].alive) {
        idx = k;
        break;
      }
    }
    this.cursor = (idx + 1) % n;
    const slot = this.slots[idx];
    slot.alive = true;
    slot.age = 0;
    slot.life = Math.max(0.18, s.life * 0.95);
    slot.x = s.x;
    slot.y = Math.max(0.06, s.y);
    slot.z = s.z;
    slot.vx = s.vx;
    slot.vy = Math.max(0.8, s.vy * 1.15);
    slot.vz = s.vz;
    slot.sizeStart = Math.max(0.32, s.size * 1.85);
    slot.sizeEnd = slot.sizeStart + Math.max(0.38, s.grow * 2.1);
    slot.alpha = Math.min(0.82, 0.46 + s.alpha * 0.48);
  }

  update(dt: number, windX: number, windZ: number, light: { r: number; g: number; b: number }, night: number): void {
    this.uColor.value.set(light.r, light.g, light.b);
    this.uNight.value = night;
    if (dt <= 0) return;

    let drawn = 0;
    const damp = Math.exp(-1.15 * dt);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.alive = false;
        continue;
      }
      s.vx = (s.vx + windX * dt * 0.35) * damp;
      s.vy = (s.vy - 8.2 * dt) * damp;
      s.vz = (s.vz + windZ * dt * 0.35) * damp;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const t = s.age / s.life;
      const w = s.sizeStart + (s.sizeEnd - s.sizeStart) * t;
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      const len = w * Math.min(3.6, 1.5 + speed * 0.16);
      const fadeIn = Math.min(1, t / 0.15);
      const fadeOut = (1 - t) * (1 - t * 0.45);
      const nightSoft = 1 - 0.38 * night;
      const a = fadeIn * fadeOut * s.alpha * nightSoft;

      const i4 = drawn * 4;
      this.posSizeArr[i4] = s.x;
      this.posSizeArr[i4 + 1] = s.y;
      this.posSizeArr[i4 + 2] = s.z;
      this.posSizeArr[i4 + 3] = w;
      this.velLenArr[i4] = s.vx;
      this.velLenArr[i4 + 1] = s.vy;
      this.velLenArr[i4 + 2] = s.vz;
      this.velLenArr[i4 + 3] = len;
      this.alphaArr[drawn] = a;
      drawn++;
    }
    this.mesh.count = drawn;
    this.mesh.visible = drawn > 0;
    if (drawn > 0) {
      this.posSizeAttr.clearUpdateRanges();
      this.posSizeAttr.addUpdateRange(0, drawn * 4);
      this.posSizeAttr.needsUpdate = true;
      this.velLenAttr.clearUpdateRanges();
      this.velLenAttr.addUpdateRange(0, drawn * 4);
      this.velLenAttr.needsUpdate = true;
      this.alphaAttr.clearUpdateRanges();
      this.alphaAttr.addUpdateRange(0, drawn);
      this.alphaAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
