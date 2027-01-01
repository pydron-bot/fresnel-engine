/**
 * 3D-Printed Building Construction Effect (`PrintedConstruction`), ported from Exo Genesis into Fresnel Engine:
 *  - Below the rising cut line: solid building with a hot glowing cyan print rim, and a glowing interior
 *    cross-section on back faces where the cut opens the mesh.
 *  - Above the cut line: additive cyan wireframe twin with animated scanlines, brightest just above the cut.
 *  - Along the cut line: rising sparks around the footprint perimeter.
 *
 * WebGPU / TSL: the solid copies are node materials (classic GLTF materials become their node twins; node materials
 * are cloned with their `shaderfx` features, e.g. flash lights) with a `print-cut` feature — the `color` slot
 * discards above the cut and darkens back faces, the `emissive` slot adds the flickering cut band (front faces) or
 * the interior glow (back faces). The wireframe twin is an additive `MeshBasicNodeMaterial` and the sparks a
 * {@link PointSpriteCloud} (WebGPU has no point size). Cut height, base, up axis, time and colour are uniforms
 * shared by every material of one construction, so progress updates never recompile.
 */
import * as THREE from 'three/webgpu';
import { Discard, dot, float, frontFacing, Fn, positionWorld, select, sin, smoothstep, uniform, vec4 } from 'three/tsl';
import { fx, type Feature } from '../core/shaderfx';
import { toNodeMaterial } from '../materials/toNodeMaterial';
import { PointSpriteCloud } from '../../vfx/particles';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const DEFAULT_COLOR = new THREE.Color('#5ff4ff');
const SPARK_COUNT = 18;

/** Id of the `shaderfx` feature on the solid (below-the-cut) materials. */
export const PRINT_CUT_FEATURE_ID = 'print-cut';

/** The uniforms one construction shares across its materials. */
export interface PrintUniforms {
  /** Cut height above `base` along `up` (m). */
  readonly cut: THREE.UniformNode<'float', number>;
  /** World position of the construction's root. */
  readonly base: THREE.UniformNode<'vec3', THREE.Vector3>;
  /** World up axis of the construction's root. */
  readonly up: THREE.UniformNode<'vec3', THREE.Vector3>;
  /** Animation time (s). */
  readonly time: THREE.UniformNode<'float', number>;
  readonly color: THREE.UniformNode<'color', THREE.Color>;
  /** Emissive gain of the cut band and the interior glow (1 = the original look; raise under bright physical sun). */
  readonly glow: THREE.UniformNode<'float', number>;
}

export interface PrintedConstructionOptions {
  /** Initial {@link PrintUniforms.glow} (default 1). */
  glow?: number;
}

function createUniforms(color: THREE.Color, glow = 1): PrintUniforms {
  return {
    cut: uniform(0) as unknown as PrintUniforms['cut'],
    base: uniform(new THREE.Vector3()) as unknown as PrintUniforms['base'],
    up: uniform(new THREE.Vector3(0, 1, 0)) as unknown as PrintUniforms['up'],
    time: uniform(0) as unknown as PrintUniforms['time'],
    color: uniform(color) as unknown as PrintUniforms['color'],
    glow: uniform(glow) as unknown as PrintUniforms['glow'],
  };
}

/** Height of the fragment above the construction base, along its up axis. */
function printHeight(u: PrintUniforms): N {
  return dot((positionWorld as N).sub(u.base), u.up);
}

/**
 * The solid material's `shaderfx` feature: discard above the cut, glowing cut band (front faces), dark interior with
 * cyan glow (back faces = the opened cross-section).
 */
export function printCutFeature(u: PrintUniforms): Feature {
  const h = (): N => printHeight(u);
  const flick = (): N => sin((u.time as N).mul(23.0).add(h().mul(9.0))).mul(0.15).add(0.85);
  return {
    id: PRINT_CUT_FEATURE_ID,
    slots: {
      shadowMask: (prev) => prev.and(h().lessThanEqual(u.cut)),
      color: (prev) =>
        Fn(() => {
          Discard(h().greaterThan(u.cut));
          const p = prev as N;
          return select(frontFacing, p, vec4(p.rgb.mul(0.08), p.a));
        })() as N,
      emissive: (prev) => {
        const band = float(1).sub(smoothstep(0.0, 0.45, (u.cut as N).sub(h())));
        const front = (prev as N).add((u.color as N).mul(band).mul(flick()).mul((u.glow as N).mul(2.6)));
        const back = (u.color as N).mul(flick().mul(0.25).add(0.55)).mul(u.glow);
        return select(frontFacing, front, back) as N;
      },
    },
  };
}

/** Additive wireframe twin shown above the cut, with rising scanlines (brightest just above the cut). */
export function createPrintWireMaterial(u: PrintUniforms): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({
    wireframe: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  m.name = 'print wireframe';
  m.fog = false;
  m.lights = false;
  m.colorNode = Fn(() => {
    const h = printHeight(u).toVar();
    Discard(h.lessThan(u.cut));
    const near = float(1).sub(smoothstep(0.0, 1.6, h.sub(u.cut)));
    const scan = sin(h.mul(4.0).sub((u.time as N).mul(5.0))).mul(0.45).add(0.55);
    const rgb = (u.color as N).mul(near.mul(2.2).add(0.7));
    return vec4(rgb, scan.mul(near.mul(0.4).add(0.6)).mul(0.34));
  })();
  return m;
}

export class PrintedConstruction {
  readonly root = new THREE.Group();
  /** Shared uniforms of this construction (cut, base, up, time, colour). */
  readonly uniforms: PrintUniforms;
  /** The rising spark sprites (1 instanced draw). */
  readonly sparks: PointSpriteCloud;
  private readonly box = new THREE.Box3();
  private readonly mats: THREE.Material[] = [];
  private readonly sparkLife = new Float32Array(SPARK_COUNT);
  private readonly q = new THREE.Quaternion();

  /** Pass a freshly cloned model; its materials are copied (node twins) & patched non-destructively. */
  constructor(model: THREE.Object3D, accentColor: THREE.ColorRepresentation = DEFAULT_COLOR, opts: PrintedConstructionOptions = {}) {
    const color = new THREE.Color(accentColor);
    const u = (this.uniforms = createUniforms(color, opts.glow ?? 1));

    this.root.name = 'fresnel-printed';
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    this.box.setFromObject(model);
    if (this.box.isEmpty()) {
      this.box.set(new THREE.Vector3(-1.5, 0, -1.5), new THREE.Vector3(1.5, 3, 1.5));
    }

    const wire = createPrintWireMaterial(u);
    this.mats.push(wire);
    const feature = printCutFeature(u);
    const solids = new Map<THREE.Material, THREE.Material>();
    const solidOf = (src: THREE.Material): THREE.Material => {
      let s = solids.get(src);
      if (!s) {
        const m = toNodeMaterial(src);
        m.side = THREE.DoubleSide;
        if ((m as { isNodeMaterial?: boolean }).isNodeMaterial) {
          const set = fx(m as THREE.NodeMaterial);
          if (!set.has(PRINT_CUT_FEATURE_ID)) set.add(feature);
        }
        s = m;
        solids.set(src, s);
        this.mats.push(s);
      }
      return s;
    };

    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (matList.some((m) => m.transparent)) {
        mesh.visible = false;
        continue;
      }
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(solidOf) : solidOf(mesh.material);
      const w = new THREE.Mesh(mesh.geometry, wire);
      w.name = 'fresnel-print-wire';
      w.position.copy(mesh.position);
      w.quaternion.copy(mesh.quaternion);
      w.scale.copy(mesh.scale);
      w.renderOrder = 2;
      w.castShadow = false;
      w.receiveShadow = false;
      mesh.parent?.add(w);
    }

    // Sparks live in root space (the root is only translated/rotated, never scaled, by its owner).
    this.sparks = new PointSpriteCloud(SPARK_COUNT, { color: '#d8fdff', size: 0.45, opacity: 0.95, additive: true, glow: true });
    this.sparks.mesh.name = 'fresnel-print-sparks';
    this.root.add(this.sparks.mesh);
  }

  /** Total root-local printable height. */
  get height(): number {
    return this.box.max.y - Math.max(0, this.box.min.y);
  }

  /** Current cut-line height above base (m). */
  get cutHeight(): number {
    return this.uniforms.cut.value;
  }

  /** Update construction progress (`0..1`) and wall/sim time (`s`). */
  setProgress(progress: number, timeSec: number): void {
    const u = this.uniforms;
    const p = 0.04 + 0.96 * Math.min(1, Math.max(0, progress));
    const lo = Math.max(0, this.box.min.y);
    const cut = lo + (this.box.max.y - lo) * p;
    u.cut.value = cut;
    u.time.value = timeSec;

    this.root.updateWorldMatrix(true, false);
    this.root.getWorldPosition(u.base.value);
    u.up.value.set(0, 1, 0).applyQuaternion(this.root.getWorldQuaternion(this.q)).normalize();

    const b = this.box;
    const pos = this.sparks.positions;
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkLife[i] -= 0.05 + Math.random() * 0.08;
      if (this.sparkLife[i] <= 0) {
        this.sparkLife[i] = 1;
        const side = Math.floor(Math.random() * 4);
        const f = Math.random();
        const x = side < 2 ? THREE.MathUtils.lerp(b.min.x, b.max.x, f) : side === 2 ? b.min.x : b.max.x;
        const z = side >= 2 ? THREE.MathUtils.lerp(b.min.z, b.max.z, f) : side === 0 ? b.min.z : b.max.z;
        pos[i * 3] = x * 0.85;
        pos[i * 3 + 2] = z * 0.85;
      }
      pos[i * 3 + 1] = cut + (1 - this.sparkLife[i]) * 0.55;
    }
    this.sparks.commit();
    this.sparks.opacity.value = 0.6 + 0.4 * Math.sin(timeSec * 31);
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    this.sparks.dispose();
  }
}
