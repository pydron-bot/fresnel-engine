/**
 * Optional WebGPU / TSL Renderer Path & High-Density Swarm Field (`webgpuPipeline.ts`)
 * for Fresnel Engine (`v3.0.0`):
 *  - `createAdaptivePipeline(scene, camera, opts)` probes WebGPU via `probeWebGpuLimits()`, initializes
 *    `three/webgpu` `WebGPURenderer` with safe adapter limits & AgX tone mapping when `preferWebGpu: true`,
 *    and falls back automatically to the full WebGL 2 `RenderPipeline` (GTAO + SSR + EnergyBloom + DoF + FXAA).
 *  - `ComputeSwarmField` drives 256–2,048 instanced ambient boids/fireflies/dust motes/drones in 1 draw call
 *    with cohesive vortex attraction, turbulence, and height clamping.
 */
import * as THREE from 'three';
import { RenderPipeline, type PipelineOptions } from '../pipeline';
import { probeWebGpuLimits, type WebGpuLimitsReport } from './bootstrap';
import {
  QUALITY_PROFILES,
  bindViewportResize,
  computeSafePixelRatio,
  detectDevice,
  type QualityTier,
} from '../../core/quality';

export type RendererBackend = 'webgpu' | 'webgl2';

export interface AdaptivePipelineOptions extends PipelineOptions {
  /** Try WebGPU (`three/webgpu`) first and fall back to WebGL 2 if unavailable (default `false`). */
  preferWebGpu?: boolean;
}

export interface AdaptivePipelineHandle {
  readonly backend: RendererBackend;
  readonly domElement: HTMLCanvasElement;
  readonly limits: WebGpuLimitsReport;
  /** Non-null when running on WebGL 2 (gives full access to GTAO/SSR/DoF/MotionBlur controls). */
  readonly webglPipeline: RenderPipeline | null;
  setQuality(tier: QualityTier): void;
  setExposure(exposure: number): void;
  render(dt: number, sunDir?: THREE.Vector3): void;
  dispose(): void;
}

interface DynamicWebGpuRenderer {
  domElement: HTMLCanvasElement;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  shadowMap: { enabled: boolean };
  init(): Promise<void>;
  setPixelRatio(pr: number): void;
  setSize(w: number, h: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

/**
 * Create an adaptive Fresnel Engine rendering pipeline supporting both WebGPU (`three/webgpu`)
 * and WebGL 2 (`RenderPipeline`) behind one unified handle.
 */
export async function createAdaptivePipeline(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  opts: AdaptivePipelineOptions = {},
): Promise<AdaptivePipelineHandle> {
  const limits = await probeWebGpuLimits();

  if (opts.preferWebGpu && limits.hasWebGPU && typeof window !== 'undefined') {
    try {
      const mod = (await import('three/webgpu')) as unknown as {
        WebGPURenderer: new (params: Record<string, unknown>) => DynamicWebGpuRenderer;
      };
      const device = detectDevice();
      let tier: QualityTier = opts.tier ?? (device.isPhone ? 'phone' : device.isIPad ? 'medium' : 'high');
      const wgpu = new mod.WebGPURenderer({
        canvas: opts.canvas,
        antialias: tier !== 'low',
        requiredLimits: limits.requiredLimits,
      });
      await wgpu.init();
      wgpu.toneMapping = THREE.AgXToneMapping;
      wgpu.toneMappingExposure = opts.exposure ?? 1.05;
      wgpu.shadowMap.enabled = QUALITY_PROFILES[tier].shadowMapSize > 0;
      if (!opts.canvas && typeof document !== 'undefined') {
        document.body.appendChild(wgpu.domElement);
      }

      let curW = window.innerWidth || 1280;
      let curH = window.innerHeight || 720;
      const resize = (w: number, h: number) => {
        curW = Math.max(1, w);
        curH = Math.max(1, h);
        const p = QUALITY_PROFILES[tier];
        wgpu.setPixelRatio(computeSafePixelRatio(device, p.renderScale));
        wgpu.setSize(curW, curH, false);
        camera.aspect = curW / curH;
        camera.updateProjectionMatrix();
      };
      const unbind = bindViewportResize(wgpu.domElement, resize);
      resize(curW, curH);

      return {
        backend: 'webgpu',
        domElement: wgpu.domElement,
        limits,
        webglPipeline: null,
        setQuality(nextTier: QualityTier) {
          tier = nextTier;
          wgpu.shadowMap.enabled = QUALITY_PROFILES[tier].shadowMapSize > 0;
          resize(curW, curH);
        },
        setExposure(v: number) {
          wgpu.toneMappingExposure = v;
        },
        render() {
          wgpu.render(scene, camera);
        },
        dispose() {
          unbind();
          wgpu.dispose();
        },
      };
    } catch {
      // Fall through cleanly to WebGL 2 RenderPipeline
    }
  }

  const pipeline = new RenderPipeline(scene, camera, opts);
  return {
    backend: 'webgl2',
    domElement: pipeline.renderer.domElement,
    limits,
    webglPipeline: pipeline,
    setQuality: (t) => pipeline.setQuality(t),
    setExposure: (v) => pipeline.setExposure(v),
    render: (dt, sunDir) => pipeline.render(dt, sunDir),
    dispose: () => pipeline.dispose(),
  };
}

// ---------- High-Density 1-Draw Instanced Boids / Firefly / Dust-Mote Swarm ----------
export interface SwarmOptions {
  count?: number;
  radius?: number;
  minY?: number;
  maxY?: number;
  speed?: number;
  color?: THREE.ColorRepresentation;
  size?: number;
}

export class ComputeSwarmField {
  readonly mesh: THREE.InstancedMesh;
  readonly count: number;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly phase: Float32Array;

  private readonly radius: number;
  private readonly minY: number;
  private readonly maxY: number;
  private readonly speed: number;
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, opts: SwarmOptions = {}) {
    this.count = Math.max(8, opts.count ?? 256);
    this.radius = opts.radius ?? 32;
    this.minY = opts.minY ?? 1.2;
    this.maxY = opts.maxY ?? 12.0;
    this.speed = opts.speed ?? 4.5;

    this.pos = new Float32Array(this.count * 3);
    this.vel = new Float32Array(this.count * 3);
    this.phase = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      const a = (i / this.count) * Math.PI * 2 + (i % 7) * 0.41;
      const r = this.radius * (0.2 + 0.8 * ((i * 73) % 100) / 100);
      this.pos[i * 3] = Math.cos(a) * r;
      this.pos[i * 3 + 1] = this.minY + ((i * 37) % 100) / 100 * (this.maxY - this.minY);
      this.pos[i * 3 + 2] = Math.sin(a) * r;
      this.vel[i * 3] = -Math.sin(a) * this.speed;
      this.vel[i * 3 + 1] = 0;
      this.vel[i * 3 + 2] = Math.cos(a) * this.speed;
      this.phase[i] = i * 0.73;
    }

    const sz = opts.size ?? 0.12;
    const geo = new THREE.OctahedronGeometry(sz, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: opts.color ?? 0x8ef5ff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'fresnel-swarm-field';
    scene.add(this.mesh);
    this.update(0.016, 0, 0, 0);
  }

  /** Step cohesive orbital boid swarm around `(centerX, centerY, centerZ)` in 1 draw call. */
  update(dt: number, centerX = 0, centerY = 0, centerZ = 0): void {
    const rMax = this.radius;
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      let px = this.pos[i3];
      let py = this.pos[i3 + 1];
      let pz = this.pos[i3 + 2];
      let vx = this.vel[i3];
      let vy = this.vel[i3 + 1];
      let vz = this.vel[i3 + 2];

      this.phase[i] += dt * 2.1;
      const dx = centerX - px;
      const dz = centerZ - pz;
      const d = Math.max(0.1, Math.hypot(dx, dz));

      // Gentle swirling vortex + radial pull when straying outside radius
      const pull = d > rMax * 0.75 ? (d - rMax * 0.75) * 0.45 : 0.08;
      vx += ((dx / d) * pull - (dz / d) * 1.15 + Math.sin(this.phase[i] * 1.3) * 0.6) * dt;
      vz += ((dz / d) * pull + (dx / d) * 1.15 + Math.cos(this.phase[i] * 1.1) * 0.6) * dt;
      const targetY = centerY + this.minY + (this.maxY - this.minY) * (0.5 + 0.42 * Math.sin(this.phase[i] * 0.7));
      vy += (targetY - py) * 1.4 * dt;

      const sp = Math.hypot(vx, vy, vz);
      if (sp > 1e-4) {
        const s = this.speed / sp;
        vx *= s;
        vy *= s;
        vz *= s;
      }

      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
      this.pos[i3] = px;
      this.pos[i3 + 1] = py;
      this.pos[i3 + 2] = pz;
      this.vel[i3] = vx;
      this.vel[i3 + 1] = vy;
      this.vel[i3 + 2] = vz;

      this.tmpPos.set(px, py, pz);
      this.tmpDir.set(vx, vy, vz).normalize();
      this.tmpQuat.setFromUnitVectors(this.up, this.tmpDir);
      const pulse = 0.75 + 0.45 * Math.sin(this.phase[i] * 2.4);
      this.tmpScale.set(pulse, pulse * 1.5, pulse);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMat);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
