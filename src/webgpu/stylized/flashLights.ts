/**
 * Zero-Recompile Dynamic Flash Lights (`DynamicFlashLights`), ported from Sign Off (`setFlash.ts`):
 *  - A fixed 4-slot view-space point-light set (`uniforms.pos[4]`, `uniforms.col[4]`) added to any lit material —
 *    explosions, muzzle flashes, lightning, hit impacts and glowing projectiles light the scene with ZERO shader
 *    recompilation and ZERO per-frame allocation.
 *  - The brightest 4 active sources (decaying bursts + per-frame emitters) are picked every frame, with optional fire
 *    or electric flicker.
 *
 * WebGPU / TSL: on node materials (`MeshLambertNodeMaterial`, `MeshStandardNodeMaterial`, …) {@link injectMaterial}
 * adds a `shaderfx` feature (`flash-lights`) to the material's emissive slot — `diffuseColor.rgb × Σ flash` added after
 * lighting, exactly what the GLSL version added to `reflectedLight.directDiffuse`. Classic (WebGL-only) materials still
 * get the original `onBeforeCompile` GLSL injection, so legacy demos keep working with the same instance.
 *
 * Why not four real `PointLight`s: the look is a wrapped (`N·L × 0.75 + 0.25`), quadratic-cutoff falloff added on top
 * of banded toon shading (not banded itself), which three's physical point lights can't reproduce; and four extra
 * analytic lights would add four light-loop iterations (with shadow-capable light nodes) to every lit material,
 * while this is 8 shared uniforms and one unrolled 4-tap sum.
 */
import * as THREE from 'three/webgpu';
import { clamp, diffuseColor, dot, float, Fn, length, max, normalView, positionView, uniform, vec3 } from 'three/tsl';
import { fx } from '../core/shaderfx';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const FLASH_SLOTS = 4;

export type FlashFlicker = 'steady' | 'fire' | 'electric';

export interface FlashUniformBlock {
  readonly pos: { value: THREE.Vector4[] };
  readonly col: { value: THREE.Vector3[] };
}

/** GLSL version of the 4-slot light sum, for classic `WebGLRenderer` materials (`onBeforeCompile`). */
export const FLASH_GLSL = /* glsl */ `
uniform vec4 uFlashPos[${FLASH_SLOTS}];
uniform vec3 uFlashCol[${FLASH_SLOTS}];
vec3 fresnelFlashLight(vec3 n, vec3 viewPos) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${FLASH_SLOTS}; i++) {
    vec3 toL = uFlashPos[i].xyz + viewPos;
    float d = length(toL);
    float a = clamp(1.0 - d / max(uFlashPos[i].w, 0.001), 0.0, 1.0);
    sum += uFlashCol[i] * (a * a) * clamp(dot(n, toL / max(d, 1e-3)) * 0.75 + 0.25, 0.0, 1.0);
  }
  return sum;
}
`;

/** Id of the `shaderfx` feature {@link DynamicFlashLights.injectMaterial} adds to node materials. */
export const FLASH_FEATURE_ID = 'flash-lights';

interface BurstSlot {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  power: number;
  reach: number;
  age: number;
  duration: number;
  flicker: FlashFlicker;
  seed: number;
}

interface Candidate {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  power: number;
  reach: number;
  flicker: FlashFlicker;
  seed: number;
}

const MAX_BURSTS = 12;
const MAX_CANDIDATES = 24;

export class DynamicFlashLights {
  /** The light slots (view space; `pos.w` = reach, `col` = colour × power × gain). Shared by both shader paths. */
  readonly uniforms: FlashUniformBlock = {
    pos: { value: Array.from({ length: FLASH_SLOTS }, () => new THREE.Vector4(0, 0, 0, 1)) },
    col: { value: Array.from({ length: FLASH_SLOTS }, () => new THREE.Vector3()) },
  };
  gain = 2.6;
  reduceMotion = false;

  private tslNodes: { pos: N[]; col: N[] } | null = null;

  private readonly bursts: BurstSlot[] = Array.from({ length: MAX_BURSTS }, (_, i) => ({
    x: 0,
    y: 0,
    z: 0,
    color: new THREE.Color(),
    power: 0,
    reach: 1,
    age: 1,
    duration: 1,
    flicker: 'steady',
    seed: i + 1,
  }));
  private nextBurst = 0;

  private readonly emitters: Candidate[] = Array.from({ length: MAX_CANDIDATES }, () => ({
    x: 0,
    y: 0,
    z: 0,
    color: new THREE.Color(),
    power: 0,
    reach: 1,
    flicker: 'steady',
    seed: 0,
  }));
  private emitterCount = 0;

  private readonly candidates: Candidate[] = Array.from({ length: MAX_CANDIDATES }, () => ({
    x: 0,
    y: 0,
    z: 0,
    color: new THREE.Color(),
    power: 0,
    reach: 1,
    flicker: 'steady',
    seed: 0,
  }));
  private readonly picked: Candidate[] = [];
  private readonly tmpV = new THREE.Vector3();

  /** Trigger a decaying point flash (explosion, muzzle blast, hit spark, lightning strike). */
  flash(
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    power = 1.6,
    reach = 8.0,
    durationSec = 0.25,
    flicker: FlashFlicker = 'steady',
  ): void {
    const slot = this.bursts[this.nextBurst];
    this.nextBurst = (this.nextBurst + 1) % MAX_BURSTS;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.color.set(color);
    slot.power = power;
    slot.reach = Math.max(0.5, reach);
    slot.age = 0;
    slot.duration = Math.max(0.03, durationSec);
    slot.flicker = flicker;
  }

  /** Push a single-frame continuous light emitter (glowing projectile, torch, charging beam). Cleared on `update()`. */
  addFrameLight(
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    power: number,
    reach: number,
    flicker: FlashFlicker = 'steady',
    seed = 1,
  ): void {
    if (power <= 0.01 || this.emitterCount >= MAX_CANDIDATES) return;
    const e = this.emitters[this.emitterCount++];
    e.x = x;
    e.y = y;
    e.z = z;
    e.color.set(color);
    e.power = power;
    e.reach = Math.max(0.5, reach);
    e.flicker = flicker;
    e.seed = seed;
  }

  /** Number of lights currently selected for the shader (0..4). */
  get activeSlots(): number {
    return this.picked.length;
  }

  /** Advance decaying bursts, pick brightest 4 sources, and write view-space uniforms. */
  update(camera: THREE.Camera, dt: number, timeSec: number): void {
    let count = 0;
    const push = (
      x: number,
      y: number,
      z: number,
      color: THREE.Color,
      power: number,
      reach: number,
      flicker: FlashFlicker,
      seed: number,
    ) => {
      if (power <= 0.01 || count >= MAX_CANDIDATES) return;
      const c = this.candidates[count++];
      c.x = x;
      c.y = y;
      c.z = z;
      c.color.copy(color);
      c.power = power;
      c.reach = reach;
      c.flicker = flicker;
      c.seed = seed;
    };

    for (const b of this.bursts) {
      if (b.age >= b.duration) continue;
      const t = b.age / b.duration;
      const falloff = (1 - t) * (1 - t);
      push(b.x, b.y, b.z, b.color, b.power * falloff, b.reach, b.flicker, b.seed);
      b.age += dt;
    }

    for (let i = 0; i < this.emitterCount; i++) {
      const e = this.emitters[i];
      push(e.x, e.y, e.z, e.color, e.power, e.reach, e.flicker, e.seed);
    }
    this.emitterCount = 0;

    // Pick brightest FLASH_SLOTS lights
    this.picked.length = 0;
    for (let i = 0; i < count; i++) {
      const c = this.candidates[i];
      if (this.picked.length < FLASH_SLOTS) {
        this.picked.push(c);
      } else {
        let weakest = 0;
        for (let j = 1; j < FLASH_SLOTS; j++) {
          if (this.picked[j].power < this.picked[weakest].power) weakest = j;
        }
        if (c.power > this.picked[weakest].power) this.picked[weakest] = c;
      }
    }

    camera.updateMatrixWorld();
    const pos = this.uniforms.pos.value;
    const col = this.uniforms.col.value;
    for (let i = 0; i < FLASH_SLOTS; i++) {
      const s = this.picked[i];
      if (!s) {
        col[i].set(0, 0, 0);
        continue;
      }
      let k = 1;
      if (!this.reduceMotion) {
        const tf = timeSec * 60 + s.seed * 17;
        if (s.flicker === 'fire') {
          k = 0.78 + 0.14 * Math.sin(tf * 0.9) + 0.08 * Math.sin(tf * 2.3 + 1.7);
        } else if (s.flicker === 'electric') {
          k = 0.6 + 0.4 * Math.abs(Math.sin(tf * 1.7) * Math.sin(tf * 0.43 + 2.1));
        }
      }
      this.tmpV.set(s.x, s.y, s.z).applyMatrix4(camera.matrixWorldInverse);
      pos[i].set(this.tmpV.x, this.tmpV.y, this.tmpV.z, s.reach);
      col[i].set(s.color.r, s.color.g, s.color.b).multiplyScalar(this.gain * s.power * k);
    }
  }

  /**
   * TSL: the summed flash irradiance (vec3) at a view-space point with view-space normal `normal`
   * (defaults: the fragment's `normalView` / `positionView`). Uniform nodes reference {@link uniforms}, so nothing
   * recompiles when lights move, change or switch off.
   */
  lightNode(normal: N = normalView, viewPos: N = positionView): N {
    const nodes = (this.tslNodes ??= {
      pos: this.uniforms.pos.value.map((v) => uniform(v)),
      col: this.uniforms.col.value.map((v) => uniform(v)),
    });
    return Fn(() => {
      let sum: N = vec3(0);
      for (let i = 0; i < FLASH_SLOTS; i++) {
        const lp = nodes.pos[i];
        const toL = lp.xyz.sub(viewPos).toVar();
        const d = length(toL).toVar();
        const a = clamp(float(1).sub(d.div(max(lp.w, 0.001))), 0, 1);
        const wrap = clamp(dot(normal, toL.div(max(d, 1e-3))).mul(0.75).add(0.25), 0, 1);
        sum = sum.add(nodes.col[i].mul(a.mul(a)).mul(wrap));
      }
      return sum;
    })();
  }

  /**
   * Add the 4-slot dynamic flash lights to a lit material. Node materials get a `shaderfx` feature
   * ({@link FLASH_FEATURE_ID}: `emissive += diffuseColor.rgb × Σ flash`); classic WebGL materials get the GLSL
   * `onBeforeCompile` injection (preserving any existing hook). Idempotent per material.
   */
  injectMaterial(material: THREE.Material): void {
    if ((material as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial) {
      const set = fx(material as THREE.NodeMaterial);
      if (set.has(FLASH_FEATURE_ID)) return;
      set.add({
        id: FLASH_FEATURE_ID,
        slots: { emissive: (prev) => prev.add(diffuseColor.rgb.mul(this.lightNode())) },
      });
      return;
    }
    const prev = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      prev?.call(material, shader, renderer);
      shader.uniforms.uFlashPos = this.uniforms.pos;
      shader.uniforms.uFlashCol = this.uniforms.col;
      if (!shader.fragmentShader.includes('fresnelFlashLight')) {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${FLASH_GLSL}`)
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directDiffuse += diffuseColor.rgb * fresnelFlashLight(normal, vViewPosition);`,
          );
      }
    };
    material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}+fresnel-flash4`;
    material.needsUpdate = true;
  }

  clear(): void {
    for (const b of this.bursts) b.age = b.duration;
    this.emitterCount = 0;
    this.picked.length = 0;
    for (let i = 0; i < FLASH_SLOTS; i++) this.uniforms.col.value[i].set(0, 0, 0);
  }
}
