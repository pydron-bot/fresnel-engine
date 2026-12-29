/**
 * Stylized Fighter & Broadcast Rendering Toolkit (`stylizedShaders.ts`), ported from Sign Off — WebGPU / TSL:
 *  1. `applyBandedRimShader` — 3-band quantized Lambert shading (a `PhongLightingModel` whose direct term quantizes
 *     N·L) + grazing Fresnel rim light + optional VHS signal-damage wear + optional 4-slot `DynamicFlashLights`,
 *     added as a `shaderfx` feature (`banded-rim`, output slot) so other features still stack.
 *  2. `addStylizedOutline` — constant-pixel screen-space backface outline. The copy draws a geometry view whose
 *     `normal` is the welded/averaged `outlineNormal` (no cracks on faceted meshes), so three's own TSL skinning
 *     skins it with the live skeleton before the clip-space push in `vertexNode`.
 *  3. `addPlanarReflection` — zero-render-target planar floor/mirror reflection sharing each mesh's geometry & live
 *     `Skeleton`: the (skinned) world position is mirrored in `vertexNode`, depth is taken from the ray's hit on the
 *     plane so foreground occluders work, and `maskNode` / `opacityNode` clip and fade it.
 *
 * Materials must be node materials (`MeshLambertNodeMaterial` from `three/webgpu`); all controller / plane fields are
 * TSL uniform nodes exposing `.value`, so game code drives them exactly as before.
 */
import * as THREE from 'three/webgpu';
import {
  abs, BRDF_Lambert, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, diffuseColor, dot, float, floor, Fn, fract, If,
  max, mix, modelViewMatrix, normalize, normalLocal, normalView, normalViewGeometry, positionLocal, positionView, positionWorld,
  screenCoordinate, select, sign, sin, smoothstep, step, transformNormalToView, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { fx } from '../core/shaderfx';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
import type { DynamicFlashLights } from './flashLights';

type U<T> = N & { value: T };
const u = <T>(v: T): U<T> => uniform(v as never) as unknown as U<T>;

// ---------- Shared Stylized Rim & Signal-Damage Uniforms ----------
export interface StylizedRimController {
  readonly rimColor: U<THREE.Color>;
  readonly rimStrength: U<number>;
  /** `0` = smooth Lambert, `1` = crisp 3-band cel shading (default `0.7`). */
  readonly band: U<number>;
  readonly signalTime: U<number>;
  readonly signalTape: U<number>;
  setRim(color: THREE.ColorRepresentation, strength?: number): void;
  setSignal(timeSec: number, tapeAmount?: number): void;
}

export function createStylizedRimController(
  color: THREE.ColorRepresentation = 0xbfd8ff,
  strength = 0.55,
  band = 0.7,
): StylizedRimController {
  const rimColor = u(new THREE.Color(color));
  const rimStrength = u(strength);
  const bandU = u(band);
  const signalTime = u(0);
  const signalTape = u(1);
  return {
    rimColor,
    rimStrength,
    band: bandU,
    signalTime,
    signalTape,
    setRim(c: THREE.ColorRepresentation, s = 0.55) {
      rimColor.value.set(c);
      rimStrength.value = s;
    },
    setSignal(t: number, tape = 1) {
      signalTime.value = t;
      signalTape.value = tape;
    },
  };
}

/** Lambert with the direct N·L pushed toward 3 bands: `mix(N·L, 0.55·step(0.11) + 0.45·step(0.53), band)`. */
export class BandedLambertLightingModel extends THREE.PhongLightingModel {
  constructor(private readonly band: N, private readonly shadowEdge?: number) {
    super(false);
  }

  direct({ lightDirection, lightColor, reflectedLight }: { lightDirection: N; lightColor: N; reflectedLight: N }): void {
    const raw: N = normalView.dot(lightDirection).clamp();
    const bands = this.shadowEdge === undefined
      ? smoothstep(0.08, 0.14, raw).mul(0.55).add(smoothstep(0.5, 0.56, raw).mul(0.45))
      : step(this.shadowEdge, raw);
    const dotNL: N = mix(raw, bands, this.band);
    reflectedLight.directDiffuse.addAssign(dotNL.mul(lightColor).mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })));
  }
}

/** Id of the `shaderfx` feature {@link applyBandedRimShader} adds. */
export const BANDED_RIM_FEATURE_ID = 'banded-rim';

/** VHS signal damage on a lit colour: grey wash, dropped scanline bands with snow, chroma edges and sparkle. */
function signalDamage(lit: N, wear: N, time: N, tape: N): N {
  return Fn(() => {
    const out = vec3(lit).toVar();
    If(wear.greaterThan(0.001), () => {
      const bandY = positionView.y.negate().mul(13).add(time.mul(2.5)).toVar();
      const band = floor(bandY);
      const h = fract(sin(band.mul(12.9898).add(floor(time.mul(7)).mul(4.1))).mul(43758.5453)).toVar();
      const drop = step(float(1).sub(wear.mul(0.4)), h).mul(tape);
      const n = fract(sin(dot(screenCoordinate.xy.add(floor(time.mul(30)).mul(17)), vec2(12.9898, 78.233))).mul(43758.5453)).toVar();
      const grey = dot(out, vec3(0.299, 0.587, 0.114)).toVar();
      out.assign(mix(out, vec3(grey).mul(0.8), wear.mul(0.4)));
      out.assign(mix(out, vec3(n.mul(0.75).add(0.15)).mul(grey.add(0.4)), drop.mul(0.7)));
      const edge = fract(bandY);
      out.addAssign(vec3(-0.1, 0.05, 0.16).mul(wear.mul(tape).mul(step(0.82, edge)).mul(step(0.5, h))));
      out.addAssign(vec3(step(float(1).sub(wear.mul(0.025)), n).mul(0.7).mul(tape)));
    });
    return out;
  })();
}

/**
 * Turn a `MeshLambertNodeMaterial` into the Sign Off fighter look: 3-band quantized Lambert lighting, Fresnel rim,
 * VHS signal-damage wear (`options.wear.value` 0..1) and optional 4-slot `DynamicFlashLights` (added at 0.65 after the
 * banding, as the GLSL version did). The rim / wear / flash terms are the material's `banded-rim` shaderfx feature.
 */
export function applyBandedRimShader(
  mat: THREE.MeshLambertNodeMaterial,
  controller: StylizedRimController,
  options: { wear?: { value: number }; flashes?: DynamicFlashLights; /** One hard shadow break in N·L. */ shadowEdge?: number } = {},
): void {
  const wearSrc = options.wear ?? { value: 0 };
  // A TSL uniform that reads the caller's `{ value }` box each frame (the box stays the single source of truth).
  const wear = (wearSrc as Partial<U<number>>).isNode ? (wearSrc as U<number>) : u(0).onObjectUpdate(() => wearSrc.value);
  const flashes = options.flashes;
  (mat as unknown as { setupLightingModel(): THREE.LightingModel }).setupLightingModel = () => new BandedLambertLightingModel(controller.band, options.shadowEdge);
  const set = fx(mat);
  if (set.has(BANDED_RIM_FEATURE_ID)) set.remove(BANDED_RIM_FEATURE_ID);
  set.add({
    id: BANDED_RIM_FEATURE_ID,
    slots: {
      output: (prev) => {
        const V = positionView.negate().normalize();
        const rimF = float(1).sub(clamp(dot(normalize(normalView), V), 0, 1));
        let lit: N = prev.rgb.add(controller.rimColor.mul(rimF.mul(rimF).mul(rimF).mul(controller.rimStrength)));
        if (flashes) lit = lit.add(flashes.lightNode().mul(diffuseColor.rgb).mul(0.65));
        return vec4(signalDamage(lit, wear, controller.signalTime, controller.signalTape), prev.a);
      },
    },
  });
  mat.userData.fresnelStylized = flashes ? 'banded-rim-flash' : 'banded-rim';
  mat.needsUpdate = true;
}

// ---------- Shared Skinned/Static Mesh Copy Helper ----------
function copyCharacterMeshes(
  model: THREE.Object3D,
  materialFor: (src: THREE.Material) => THREE.Material,
  renderOrder: number,
  geometryFor: (src: THREE.BufferGeometry) => THREE.BufferGeometry = (g) => g,
  skipPrefix = 'fx_',
): THREE.Mesh[] {
  const originals: THREE.Mesh[] = [];
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.userData.fresnelCopy) return;
    if (skipPrefix && m.name.toLowerCase().startsWith(skipPrefix)) return;
    originals.push(m);
  });

  const copies: THREE.Mesh[] = [];
  for (const src of originals) {
    const srcMat = Array.isArray(src.material) ? src.material[0] : src.material;
    const mat = materialFor(srcMat);
    const geo = geometryFor(src.geometry);
    let copy: THREE.Mesh;
    if ((src as THREE.SkinnedMesh).isSkinnedMesh) {
      const sk = src as THREE.SkinnedMesh;
      const sm = new THREE.SkinnedMesh(geo, mat);
      sm.bind(sk.skeleton, sk.bindMatrix);
      copy = sm;
    } else {
      copy = new THREE.Mesh(geo, mat);
    }
    copy.name = `${src.name}__copy`;
    copy.position.copy(src.position);
    copy.quaternion.copy(src.quaternion);
    copy.scale.copy(src.scale);
    copy.renderOrder = renderOrder;
    copy.frustumCulled = false;
    copy.userData.fresnelCopy = true;
    src.parent?.add(copy);
    copies.push(copy);
  }
  return copies;
}

// ---------- Constant-Pixel Screen-Space Outline ----------
const OUTLINE_UNIFORMS = {
  width: u(1.6),
  height: u(720),
  color: u(new THREE.Color(0x07060c)),
};

/** Keep outline stroke width crisp and resolution-independent (~1.4 px at 720p). */
export function setStylizedOutlineSize(heightPx: number, widthAt720 = 1.45): void {
  OUTLINE_UNIFORMS.height.value = Math.max(1, heightPx);
  OUTLINE_UNIFORMS.width.value = Math.max(1, widthAt720 * (heightPx / 720));
}

/** Weld/average normals across shared vertex positions so faceted geometry doesn't crack. */
export function computeWeldedOutlineNormals(g: THREE.BufferGeometry): void {
  if (g.hasAttribute('outlineNormal')) return;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  if (!pos || !nor) return;
  const sums = new Map<string, THREE.Vector3>();
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    let s = sums.get(k);
    if (!s) sums.set(k, (s = new THREE.Vector3()));
    s.add(n.fromBufferAttribute(nor, i));
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(key(i))!;
    n.copy(s).normalize();
    out[i * 3] = n.x;
    out[i * 3 + 1] = n.y;
    out[i * 3 + 2] = n.z;
  }
  g.setAttribute('outlineNormal', new THREE.BufferAttribute(out, 3));
}

const outlineViews = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * A geometry sharing every buffer of `g` (index, position, skin indices/weights, uvs …) whose `normal` is the welded
 * `outlineNormal`: three's skinning then skins the outline direction with the bones. Never dispose it on its own —
 * the buffers belong to the source geometry.
 */
export function outlineGeometryView(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let v = outlineViews.get(g);
  if (v) return v;
  computeWeldedOutlineNormals(g);
  v = new THREE.BufferGeometry();
  v.name = `${g.name}__outline`;
  v.setIndex(g.index);
  for (const [name, attr] of Object.entries(g.attributes)) v.setAttribute(name, attr);
  const on = g.getAttribute('outlineNormal') ?? g.getAttribute('normal');
  if (on) v.setAttribute('normal', on);
  v.morphAttributes = g.morphAttributes;
  v.morphTargetsRelative = g.morphTargetsRelative;
  for (const gr of g.groups) v.addGroup(gr.start, gr.count, gr.materialIndex);
  v.setDrawRange(g.drawRange.start, g.drawRange.count);
  v.boundingBox = g.boundingBox;
  v.boundingSphere = g.boundingSphere;
  v.userData.fresnelOutlineView = true;
  outlineViews.set(g, v);
  return v;
}

let outlineMaterial: THREE.MeshBasicNodeMaterial | null = null;

/** The shared outline material: back faces pushed out along the (skinned) welded normal by a constant pixel width. */
export function stylizedOutlineMaterial(): THREE.MeshBasicNodeMaterial {
  if (outlineMaterial) return outlineMaterial;
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  mat.name = 'fresnel-stylized-outline';
  mat.colorNode = vec4(OUTLINE_UNIFORMS.color, 1);
  mat.vertexNode = Fn(() => {
    // positionLocal / normalLocal are already skinned (and morphed) here: setupPosition runs before vertexNode.
    const clip: N = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1))).toVar();
    const on = normalize(transformNormalToView(normalLocal));
    const onClip: N = cameraProjectionMatrix.mul(vec4(on, 0));
    const P: N = cameraProjectionMatrix;
    const aspectFix = vec2(P.element(0).x.div(P.element(1).y), 1);
    const push = normalize(onClip.xy.add(1e-6)).mul(OUTLINE_UNIFORMS.width.mul(2).div(OUTLINE_UNIFORMS.height)).mul(clip.w).mul(aspectFix);
    return vec4(clip.xy.add(push), clip.z, clip.w);
  })();
  outlineMaterial = mat;
  return mat;
}

export function addStylizedOutline(
  model: THREE.Object3D,
  color: THREE.ColorRepresentation = 0x07060c,
): THREE.Mesh[] {
  OUTLINE_UNIFORMS.color.value.set(color);
  const mat = stylizedOutlineMaterial();
  return copyCharacterMeshes(model, () => mat, 0, outlineGeometryView);
}

// ---------- Zero-RT Planar Floor / Mirror Reflection ----------
export interface ReflectionPlane {
  /** Plane `xyz` normal and `w` offset (`dot(p, n) = w`). */
  readonly plane: U<THREE.Vector4>;
  readonly strength: U<number>;
  readonly fade: U<number>;
  /** In-plane bounds `[minX, maxX, minY, maxY]` (z replaces the axis along the normal). */
  readonly bounds: U<THREE.Vector4>;
}

export function createReflectionPlane(
  normal: [number, number, number],
  d: number,
  fade = 1.8,
  bounds: [number, number, number, number] = [-99, 99, -99, 99],
): ReflectionPlane {
  return {
    plane: u(new THREE.Vector4(normal[0], normal[1], normal[2], d)),
    strength: u(0),
    fade: u(fade),
    bounds: u(new THREE.Vector4(...bounds)),
  };
}

function makeReflectionMaterial(src: THREE.Material, p: ReflectionPlane): THREE.MeshLambertNodeMaterial {
  const s = src as THREE.MeshLambertMaterial;
  const m = new THREE.MeshLambertNodeMaterial({
    color: s.color ? s.color.clone() : new THREE.Color(0xffffff),
    map: s.map ?? null,
    vertexColors: !!s.vertexColors,
    transparent: true,
    depthWrite: true,
    side: THREE.BackSide,
    depthFunc: THREE.LessDepth,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  m.name = 'fresnel-planar-reflect';
  const n = p.plane.xyz;
  const w = p.plane.w;
  // Signed height above the plane (linear in world position, so interpolating it is exact).
  const above = dot(positionWorld, n).sub(w);
  const mirrored = positionWorld.sub(n.mul(above.mul(2)));
  const ray = mirrored.sub(cameraPosition);
  const rn = dot(ray, n);
  const t = w.sub(dot(cameraPosition, n)).div(max(abs(rn), 1e-4)).mul(sign(rn));
  const onPlane = cameraPosition.add(ray.mul(t));
  const vAbove = varying(above, 'vRefAbove');
  const vOnPlane = varying(onPlane, 'vRefOnPlane');
  m.vertexNode = Fn(() => {
    const viewProj = cameraProjectionMatrix.mul(cameraViewMatrix);
    const clipM = viewProj.mul(vec4(mirrored, 1)).toVar();
    const clipP = viewProj.mul(vec4(onPlane.add(n.mul(0.05)), 1)).toVar();
    return vec4(clipM.xy, clipP.z.div(clipP.w).mul(clipM.w), clipM.w);
  })();
  // The mirrored copy draws its back faces: light it with the un-flipped normal, as the GLSL version did.
  m.normalNode = normalViewGeometry;
  const onX = select(abs(n.x).greaterThan(0.5), vOnPlane.z, vOnPlane.x);
  const onY = select(abs(n.y).greaterThan(0.5), vOnPlane.z, vOnPlane.y);
  const b = p.bounds;
  m.maskNode = p.strength.greaterThan(0.001)
    .and(vAbove.greaterThanEqual(-0.01))
    .and(onX.greaterThanEqual(b.x)).and(onX.lessThanEqual(b.y))
    .and(onY.greaterThanEqual(b.z)).and(onY.lessThanEqual(b.w));
  const fadeK = select(p.fade.greaterThan(0), float(1).sub(smoothstep(0, max(p.fade, 1e-4), vAbove)), float(1));
  m.opacityNode = clamp(p.strength.mul(fadeK), 0, 1);
  return m;
}

export function addPlanarReflection(model: THREE.Object3D, plane: ReflectionPlane): THREE.Mesh[] {
  return copyCharacterMeshes(model, (src) => makeReflectionMaterial(src, plane), 2);
}
