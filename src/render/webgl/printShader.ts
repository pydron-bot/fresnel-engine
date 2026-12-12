/**
 * 3D-Printed Building Construction Effect (`PrintedConstruction`), ported from Exo Genesis into Fresnel Engine:
 *  - Below the rising cut line: solid building with a hot glowing cyan print rim and glowing interior cross-section
 *    on backfaces (`!gl_FrontFacing`) where the cut opens the mesh.
 *  - Above the cut line: additive cyan wireframe twin with animated vertical scanlines.
 *  - Along the cut line: rising dynamic sparks around the footprint perimeter.
 */
import * as THREE from 'three';

const DEFAULT_COLOR = new THREE.Color('#5ff4ff');
const SPARK_COUNT = 18;

let cachedSparkDot: THREE.Texture | null = null;
function getSparkDot(): THREE.Texture | null {
  if (cachedSparkDot) return cachedSparkDot;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  cachedSparkDot = new THREE.CanvasTexture(c);
  return cachedSparkDot;
}

interface PrintUniforms {
  uCut: { value: number };
  uBase: { value: THREE.Vector3 };
  uUp: { value: THREE.Vector3 };
  uPrT: { value: number };
  uPrCol: { value: THREE.Color };
}

const VERT_DECL = /* glsl */ `
  uniform vec3 uBase, uUp;
  varying float vPrH;`;

const VERT_BODY = /* glsl */ `
  {
    vec4 prW = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      prW = instanceMatrix * prW;
    #endif
    vPrH = dot((modelMatrix * prW).xyz - uBase, uUp);
  }`;

const FRAG_DECL = /* glsl */ `
  uniform float uCut, uPrT;
  uniform vec3 uPrCol;
  varying float vPrH;`;

function patchVertex(sh: { vertexShader: string }): void {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>${VERT_DECL}`)
    .replace('#include <project_vertex>', `#include <project_vertex>${VERT_BODY}`);
}

function makeSolidMaterial(src: THREE.Material, u: PrintUniforms): THREE.Material {
  const m = src.clone();
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    patchVertex(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${FRAG_DECL}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vPrH > uCut) discard;`,
      );
    if (sh.fragmentShader.includes('#include <emissivemap_fragment>')) {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float band = 1.0 - smoothstep(0.0, 0.45, uCut - vPrH);
          float flick = 0.85 + 0.15 * sin(uPrT * 23.0 + vPrH * 9.0);
          totalEmissiveRadiance += uPrCol * band * 2.6 * flick;
          if (!gl_FrontFacing) {
            diffuseColor.rgb *= 0.08;
            totalEmissiveRadiance = uPrCol * (0.55 + 0.25 * flick);
          }
        }`,
      );
    } else {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight += uPrCol * (1.0 - smoothstep(0.0, 0.45, uCut - vPrH)) * 2.0;
        #include <opaque_fragment>`,
      );
    }
  };
  m.customProgramCacheKey = () => 'fresnel-print-solid';
  m.needsUpdate = true;
  return m;
}

function makeWireMaterial(u: PrintUniforms, color: THREE.Color): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color,
    wireframe: true,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    patchVertex(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${FRAG_DECL}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vPrH < uCut) discard;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float near = 1.0 - smoothstep(0.0, 1.6, vPrH - uCut);
        float scan = 0.55 + 0.45 * sin(vPrH * 4.0 - uPrT * 5.0);
        outgoingLight *= 0.7 + 2.2 * near;
        diffuseColor.a *= scan * (0.6 + 0.4 * near);
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'fresnel-print-wire';
  return m;
}

export class PrintedConstruction {
  readonly root = new THREE.Group();
  private readonly u: PrintUniforms;
  private readonly box = new THREE.Box3();
  private readonly mats: THREE.Material[] = [];
  private readonly sparks: THREE.Points;
  private readonly sparkPos = new Float32Array(SPARK_COUNT * 3);
  private readonly sparkLife = new Float32Array(SPARK_COUNT);
  private readonly q = new THREE.Quaternion();

  /** Pass a freshly cloned model; its materials are cloned & patched non-destructively. */
  constructor(model: THREE.Object3D, accentColor: THREE.ColorRepresentation = DEFAULT_COLOR) {
    const color = new THREE.Color(accentColor);
    this.u = {
      uCut: { value: 0 },
      uBase: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uPrT: { value: 0 },
      uPrCol: { value: color },
    };

    this.root.name = 'fresnel-printed';
    this.root.add(model);
    this.root.updateMatrixWorld(true);
    this.box.setFromObject(model);
    if (this.box.isEmpty()) {
      this.box.set(new THREE.Vector3(-1.5, 0, -1.5), new THREE.Vector3(1.5, 3, 1.5));
    }

    const wire = makeWireMaterial(this.u, color);
    this.mats.push(wire);
    const solids = new Map<THREE.Material, THREE.Material>();
    const solidOf = (m: THREE.Material) => {
      let s = solids.get(m);
      if (!s) {
        s = makeSolidMaterial(m, this.u);
        solids.set(m, s);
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
      mesh.parent?.add(w);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
    const sm = new THREE.PointsMaterial({
      color: '#d8fdff',
      size: 0.45,
      map: getSparkDot(),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mats.push(sm);
    this.sparks = new THREE.Points(g, sm);
    this.sparks.frustumCulled = false;
    this.root.add(this.sparks);
  }

  /** Total root-local printable height. */
  get height(): number {
    return this.box.max.y - Math.max(0, this.box.min.y);
  }

  /** Current cut-line height above base (m). */
  get cutHeight(): number {
    return this.u.uCut.value;
  }

  /** Update construction progress (`0..1`) and wall/sim time (`s`). */
  setProgress(progress: number, timeSec: number): void {
    const p = 0.04 + 0.96 * Math.min(1, Math.max(0, progress));
    const lo = Math.max(0, this.box.min.y);
    const cut = lo + (this.box.max.y - lo) * p;
    this.u.uCut.value = cut;
    this.u.uPrT.value = timeSec;

    this.root.updateWorldMatrix(true, false);
    this.root.getWorldPosition(this.u.uBase.value);
    this.u.uUp.value.set(0, 1, 0).applyQuaternion(this.root.getWorldQuaternion(this.q)).normalize();

    const b = this.box;
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkLife[i] -= 0.05 + Math.random() * 0.08;
      if (this.sparkLife[i] <= 0) {
        this.sparkLife[i] = 1;
        const side = Math.floor(Math.random() * 4);
        const f = Math.random();
        const x = side < 2 ? THREE.MathUtils.lerp(b.min.x, b.max.x, f) : side === 2 ? b.min.x : b.max.x;
        const z = side >= 2 ? THREE.MathUtils.lerp(b.min.z, b.max.z, f) : side === 0 ? b.min.z : b.max.z;
        this.sparkPos[i * 3] = x * 0.85;
        this.sparkPos[i * 3 + 2] = z * 0.85;
      }
      this.sparkPos[i * 3 + 1] = cut + (1 - this.sparkLife[i]) * 0.55;
    }
    (this.sparks.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.sparks.material as THREE.PointsMaterial).opacity = 0.6 + 0.4 * Math.sin(timeSec * 31);
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    this.sparks.geometry.dispose();
  }
}
