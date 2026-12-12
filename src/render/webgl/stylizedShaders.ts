/**
 * Stylized Fighter & Broadcast Rendering Toolkit (`stylizedShaders.ts`), ported from Sign Off into Fresnel Engine:
 *  1. `applyBandedRimShader` — 3-band quantized Lambert shading + grazing Fresnel rim light + optional
 *     VHS signal-damage wear (`uWear`) + optional 4-slot `DynamicFlashLights` integration.
 *  2. `addStylizedOutline` — Constant-pixel screen-space backface outline with averaged/welded `outlineNormal`
 *     (eliminating cracks on faceted meshes) and full skeletal `USE_SKINNING` support.
 *  3. `addPlanarReflection` — Zero-render-target planar floor/mirror reflection sharing each mesh's geometry
 *     & live `Skeleton`, projecting fragment depth onto the reflection plane so foreground occluders work cleanly.
 */
import * as THREE from 'three';
import { FLASH_GLSL, type DynamicFlashLights } from './flashLights';

// ---------- Shared Stylized Rim & Signal-Damage Uniforms ----------
export interface StylizedRimController {
  readonly rimColor: { value: THREE.Color };
  readonly rimStrength: { value: number };
  /** `0` = smooth Lambert, `1` = crisp 3-band cel shading (default `0.7`). */
  readonly band: { value: number };
  readonly signalTime: { value: number };
  readonly signalTape: { value: number };
  setRim(color: THREE.ColorRepresentation, strength?: number): void;
  setSignal(timeSec: number, tapeAmount?: number): void;
}

export function createStylizedRimController(
  color: THREE.ColorRepresentation = 0xbfd8ff,
  strength = 0.55,
  band = 0.7,
): StylizedRimController {
  const rimColor = { value: new THREE.Color(color) };
  const rimStrength = { value: strength };
  const bandU = { value: band };
  const signalTime = { value: 0 };
  const signalTape = { value: 1 };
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

const BANDED_LAMBERT = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
  [
    'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
    'float bands = 0.55 * smoothstep(0.08, 0.14, dotNL) + 0.45 * smoothstep(0.5, 0.56, dotNL);',
    'dotNL = mix(dotNL, bands, uBand);',
  ].join('\n'),
);

const SIGNAL_DAMAGE_GLSL = /* glsl */ `
if (uWear > 0.001) {
  float bandY = vViewPosition.y * 13.0 + uSigTime * 2.5;
  float band = floor(bandY);
  float h = fract(sin(band * 12.9898 + floor(uSigTime * 7.0) * 4.1) * 43758.5453);
  float drop = step(1.0 - uWear * 0.4, h) * uSigTape;
  float n = fract(sin(dot(gl_FragCoord.xy + floor(uSigTime * 30.0) * 17.0, vec2(12.9898, 78.233))) * 43758.5453);
  float grey = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
  outgoingLight = mix(outgoingLight, vec3(grey) * 0.8, uWear * 0.4);
  outgoingLight = mix(outgoingLight, vec3(0.15 + 0.75 * n) * (0.4 + grey), drop * 0.7);
  float edge = fract(bandY);
  outgoingLight += vec3(-0.1, 0.05, 0.16) * (uWear * uSigTape * step(0.82, edge) * step(0.5, h));
  outgoingLight += vec3(step(1.0 - uWear * 0.025, n) * 0.7 * uSigTape);
}
`;

/**
 * Patch a `MeshLambertMaterial` with 3-band quantized Lambert lighting, Fresnel rim,
 * VHS signal-damage wear, and optional 4-slot `DynamicFlashLights`.
 */
export function applyBandedRimShader(
  mat: THREE.MeshLambertMaterial,
  controller: StylizedRimController,
  options: { wear?: { value: number }; flashes?: DynamicFlashLights } = {},
): void {
  const wear = options.wear ?? { value: 0 };
  const flashes = options.flashes;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = controller.rimColor;
    shader.uniforms.uRimStrength = controller.rimStrength;
    shader.uniforms.uBand = controller.band;
    shader.uniforms.uWear = wear;
    shader.uniforms.uSigTime = controller.signalTime;
    shader.uniforms.uSigTape = controller.signalTape;
    if (flashes) {
      shader.uniforms.uFlashPos = flashes.uniforms.pos;
      shader.uniforms.uFlashCol = flashes.uniforms.col;
    }
    const extraDecl = [
      'uniform vec3 uRimColor;',
      'uniform float uRimStrength;',
      'uniform float uBand;',
      'uniform float uWear;',
      'uniform float uSigTime;',
      'uniform float uSigTape;',
      flashes ? FLASH_GLSL : '',
    ].join('\n');
    const flashAdd = flashes
      ? 'outgoingLight += 0.65 * fresnelFlashLight(normal, vViewPosition) * diffuseColor.rgb;\n'
      : '';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${extraDecl}`)
      .replace('#include <lights_lambert_pars_fragment>', BANDED_LAMBERT)
      .replace(
        '#include <opaque_fragment>',
        `float rimF = 1.0 - saturate(dot(normalize(normal), normalize(vViewPosition)));
        outgoingLight += uRimColor * (rimF * rimF * rimF * uRimStrength);
        ${flashAdd}${SIGNAL_DAMAGE_GLSL}
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => (flashes ? 'fresnel-banded-rim-flash' : 'fresnel-banded-rim');
  mat.needsUpdate = true;
}

// ---------- Shared Skinned/Static Mesh Copy Helper ----------
function copyCharacterMeshes(
  model: THREE.Object3D,
  materialFor: (src: THREE.Material) => THREE.Material,
  renderOrder: number,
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
    let copy: THREE.Mesh;
    if ((src as THREE.SkinnedMesh).isSkinnedMesh) {
      const sk = src as THREE.SkinnedMesh;
      const sm = new THREE.SkinnedMesh(sk.geometry, mat);
      sm.bind(sk.skeleton, sk.bindMatrix);
      copy = sm;
    } else {
      copy = new THREE.Mesh(src.geometry, mat);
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
  width: { value: 1.6 },
  height: { value: 720 },
  color: { value: new THREE.Color(0x07060c) },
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

export function addStylizedOutline(
  model: THREE.Object3D,
  color: THREE.ColorRepresentation = 0x07060c,
): THREE.Mesh[] {
  OUTLINE_UNIFORMS.color.value.set(color);
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineWidth = OUTLINE_UNIFORMS.width;
    shader.uniforms.uOutlineHeight = OUTLINE_UNIFORMS.height;
    shader.uniforms.diffuse = OUTLINE_UNIFORMS.color;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 outlineNormal;\nuniform float uOutlineWidth;\nuniform float uOutlineHeight;',
      )
      .replace(
        '#include <project_vertex>',
        [
          '#include <project_vertex>',
          'vec3 on = outlineNormal;',
          '#ifdef USE_SKINNING',
          'mat4 outlineSkin = bindMatrixInverse * (skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW) * bindMatrix;',
          'on = (outlineSkin * vec4(on, 0.0)).xyz;',
          '#endif',
          'vec4 onClip = projectionMatrix * vec4(normalize(normalMatrix * on), 0.0);',
          'gl_Position.xy += normalize(onClip.xy + 1e-6) * uOutlineWidth * 2.0 / uOutlineHeight * gl_Position.w * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0);',
        ].join('\n'),
      );
  };
  mat.customProgramCacheKey = () => 'fresnel-stylized-outline';
  const copies = copyCharacterMeshes(model, () => mat, 0);
  for (const c of copies) computeWeldedOutlineNormals(c.geometry);
  return copies;
}

// ---------- Zero-RT Planar Floor / Mirror Reflection ----------
export interface ReflectionPlane {
  readonly plane: { value: THREE.Vector4 };
  readonly strength: { value: number };
  readonly fade: { value: number };
  readonly bounds: { value: THREE.Vector4 };
}

export function createReflectionPlane(
  normal: [number, number, number],
  d: number,
  fade = 1.8,
  bounds: [number, number, number, number] = [-99, 99, -99, 99],
): ReflectionPlane {
  return {
    plane: { value: new THREE.Vector4(normal[0], normal[1], normal[2], d) },
    strength: { value: 0 },
    fade: { value: fade },
    bounds: { value: new THREE.Vector4(...bounds) },
  };
}

function makeReflectionMaterial(src: THREE.Material, p: ReflectionPlane): THREE.MeshLambertMaterial {
  const s = src as THREE.MeshLambertMaterial;
  const m = new THREE.MeshLambertMaterial({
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
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPlane = p.plane;
    shader.uniforms.uStrength = p.strength;
    shader.uniforms.uFade = p.fade;
    shader.uniforms.uBounds = p.bounds;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uPlane;\nvarying float vAbove;\nvarying vec3 vOnPlane;')
      .replace(
        '#include <defaultnormal_vertex>',
        '#include <defaultnormal_vertex>\n#ifdef FLIP_SIDED\ntransformedNormal = -transformedNormal;\n#endif',
      )
      .replace(
        '#include <project_vertex>',
        [
          '#include <project_vertex>',
          'vec4 rw = modelMatrix * vec4(transformed, 1.0);',
          'vAbove = dot(rw.xyz, uPlane.xyz) - uPlane.w;',
          'vec3 mirrored = rw.xyz - 2.0 * vAbove * uPlane.xyz;',
          'vec3 ray = mirrored - cameraPosition;',
          'float t = (uPlane.w - dot(cameraPosition, uPlane.xyz)) / max(abs(dot(ray, uPlane.xyz)), 1e-4) * sign(dot(ray, uPlane.xyz));',
          'vOnPlane = cameraPosition + ray * t;',
          'vec4 clipM = projectionMatrix * viewMatrix * vec4(mirrored, 1.0);',
          'vec4 clipP = projectionMatrix * viewMatrix * vec4(vOnPlane + uPlane.xyz * 0.05, 1.0);',
          'gl_Position = vec4(clipM.xy, clipP.z / clipP.w * clipM.w, clipM.w);',
        ].join('\n'),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec4 uPlane;\nuniform float uStrength;\nuniform float uFade;\nuniform vec4 uBounds;\nvarying float vAbove;\nvarying vec3 vOnPlane;',
      )
      .replace(
        '#include <clipping_planes_fragment>',
        [
          '#include <clipping_planes_fragment>',
          'float onX = abs(uPlane.x) > 0.5 ? vOnPlane.z : vOnPlane.x;',
          'float onY = abs(uPlane.y) > 0.5 ? vOnPlane.z : vOnPlane.y;',
          'if (uStrength <= 0.001 || vAbove < -0.01 || onX < uBounds.x || onX > uBounds.y || onY < uBounds.z || onY > uBounds.w) discard;',
          'diffuseColor.a = uStrength * (uFade > 0.0 ? 1.0 - smoothstep(0.0, uFade, vAbove) : 1.0);',
        ].join('\n'),
      );
  };
  m.customProgramCacheKey = () => 'fresnel-planar-reflect';
  return m;
}

export function addPlanarReflection(model: THREE.Object3D, plane: ReflectionPlane): THREE.Mesh[] {
  return copyCharacterMeshes(model, (src) => makeReflectionMaterial(src, plane), 2);
}
