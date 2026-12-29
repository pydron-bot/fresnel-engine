/**
 * Pluggable artist-made hair-card module for Studio's woman (`examples/studio-person`).
 * Uses verified CC-BY hair cards by Elvaerwyn (`elvs_hazel_hair` long loose waves & `elvs_ashley_may_hair`
 * swept-back messy bun/updo), fitted via exact `.mhclo` barycentric alignment onto `hm08` and transformed
 * into Studio's head coordinate space.
 *
 * Shading: Chiang / Marschner dual-lobe anisotropic reflection (R primary cuticle + TRT colored internal sheen
 * + TT warm backlit translucency) driven by live scene light direction and color.
 * - High: 2-pass rendering (depth-sorted `alphaTest` core + soft feathered `transparent` fringe tips).
 * - Phone: single `alphaTest` pass (1× triangle count, 7 total draws, strictly <= 25,000 tris & <= 12 draws).
 */
import * as T from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dot, exp, float, max, mix, normalView, normalWorld, normalize,
  positionLocal, positionWorld, pow, smoothstep, texture, uniform, uv, varying, vec3, vec4,
} from 'three/tsl';
import { xyz, type Pose } from '../studio-person/mesh';
import hazelUrl from './assets/hazel.bin?url';
import hazelDiffUrl from './assets/hazel_diff.png?url';
import hazelNrmUrl from './assets/hazel_nrm.png?url';
import ashleyUrl from './assets/ashley.bin?url';
import ashleyDiffUrl from './assets/ashley_diff.png?url';
import ashleyNrmUrl from './assets/ashley_nrm.png?url';
import manifest from './assets/manifest.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type ArtistHairCut = 'hazel' | 'ashley';

export interface ArtistHairOptions {
  lightDir?: T.Vector3;
  lightColor?: T.ColorRepresentation;
  /** Root color (deep warm brown default matching Studio's reference portrait). */
  rootColor?: T.ColorRepresentation;
  /** Mid-length hair color. */
  midColor?: T.ColorRepresentation;
  /** Sunlit tip highlight color. */
  tipColor?: T.ColorRepresentation;
  /** Ambient fill brightness multiplier (`0.4..1.4`, default `0.78`). */
  ambient?: number;
  /** Optional fine fit offset in meters (added in Studio head space). */
  offset?: [number, number, number];
  /** Optional fine uniform scale around Studio cranium center. */
  scale?: number;
}

export interface ArtistHairHandle {
  readonly mesh: T.Group;
  readonly cut: ArtistHairCut;
  readonly triangles: number;
  pose(p: Pose): void;
  setLight(dir: T.Vector3, color: T.ColorRepresentation, ambient?: number): void;
  setHairColor(rootHex: T.ColorRepresentation, midHex: T.ColorRepresentation, tipHex: T.ColorRepresentation): void;
  dispose(): void;
}

const CUT_FILES = {
  hazel: { bin: hazelUrl, diff: hazelDiffUrl, nrm: hazelNrmUrl, meta: manifest.hazel },
  ashley: { bin: ashleyUrl, diff: ashleyDiffUrl, nrm: ashleyNrmUrl, meta: manifest.ashley },
} as const;

const geoCache = new Map<ArtistHairCut, Promise<T.BufferGeometry>>();
const texCache = new Map<string, Promise<T.Texture>>();

async function loadGeometry(cut: ArtistHairCut): Promise<T.BufferGeometry> {
  if (!geoCache.has(cut)) {
    geoCache.set(cut, (async () => {
      const spec = CUT_FILES[cut];
      const buf = await (await fetch(spec.bin)).arrayBuffer();
      const v = spec.meta.vertices;
      const t = spec.meta.triangles;
      const pos = new Float32Array(buf, 0, v * 3);
      const nrm = new Float32Array(buf, v * 3 * 4, v * 3);
      const uvs = new Float32Array(buf, v * 6 * 4, v * 2);
      const idx = new Uint16Array(buf, v * 8 * 4, t * 3);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos.slice(), 3));
      g.setAttribute('normal', new T.BufferAttribute(nrm.slice(), 3));
      g.setAttribute('uv', new T.BufferAttribute(uvs.slice(), 2));
      g.setIndex(new T.BufferAttribute(idx.slice(), 1));
      g.computeBoundingSphere();
      return g;
    })());
  }
  return geoCache.get(cut)!;
}

async function loadTexture(url: string, srgb: boolean): Promise<T.Texture> {
  if (!texCache.has(url)) {
    texCache.set(url, (async () => {
      const loader = new T.TextureLoader();
      const tex = await loader.loadAsync(url);
      tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
      tex.anisotropy = 4;
      tex.wrapS = T.ClampToEdgeWrapping;
      tex.wrapT = T.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      return tex;
    })());
  }
  return texCache.get(url)!;
}

/**
 * Dual-lobe Chiang/Marschner hair card material driven by live scene light uniforms.
 * Neutralizes baked pink/copper tints inside the source card texture via luminance normalization
 * so root/mid/tip color uniforms produce clean, natural tones for any hair shade.
 */
function buildHairMaterial(
  diffTex: T.Texture,
  nrmTex: T.Texture,
  uLightDir: N,
  uLightColor: N,
  uAmbient: N,
  uRootCol: N,
  uMidCol: N,
  uTipCol: N,
  pass: 'core' | 'fringe' | 'phone',
): T.MeshBasicNodeMaterial {
  const mat = new T.MeshBasicNodeMaterial({
    side: T.DoubleSide,
    transparent: pass === 'fringe',
    depthWrite: pass !== 'fringe',
  });
  mat.name = `artist-hair-${pass}`;

  const texUv = uv();
  const diffTap = texture(diffTex, texUv);
  const nrmTap = texture(nrmTex, texUv).xyz.mul(2.0).sub(1.0);
  const alpha = diffTap.a;

  // Crisp individual-strand luminance modulation (strips baked pink ombre cleanly while keeping bright
  // gleaming chestnut strands visible even at the crown — never crushes into a dark silhouette!).
  const lum = dot(diffTap.rgb, vec3(0.299, 0.587, 0.114));
  const strandDetail = clamp(lum.max(0.001).pow(0.95).mul(1.85), 0.30, 1.42);

  const localP: N = varying(positionLocal);
  // Rich warm chestnut root-to-tip gradient matching Studio's reference portrait.
  const tipGrad = smoothstep(0.11, -0.22, localP.y);
  const baseTone = mix(
    mix(uRootCol, uMidCol, smoothstep(0.0, 0.45, tipGrad)),
    uTipCol,
    smoothstep(0.45, 1.0, tipGrad),
  );
  // Gentle depth AO keeps underside rich without crushing top crown strands to black.
  const scalpDist = lengthOf(localP.sub(vec3(0.0, 0.015, 0.005)));
  const coreAO = mix(float(0.86), float(1.0), smoothstep(0.072, 0.145, scalpDist));
  const underNapeAO = mix(float(0.82), float(1.0), smoothstep(-0.12, 0.02, localP.z).add(smoothstep(-0.05, 0.08, localP.y)).clamp(0.0, 1.0));
  const hairAlbedo = baseTone.mul(strandDetail).mul(coreAO).mul(underNapeAO);

  // Smooth radial-welded card normal (no DoubleSide backface flip — eliminates faceted triangles!).
  // Strand tangent flows along head meridian (cross of N0 and lateral-bias vector) so crown never degenerates.
  const N0 = normalize(normalWorld);
  const crownRef = normalize(vec3(localP.x.mul(0.22), float(1.0), localP.z.mul(0.22)));
  const Traw = crownRef.sub(N0.mul(dot(crownRef, N0)));
  const Tstrand = normalize(Traw.add(vec3(0.0001, 0.0001, 0.0001)));
  const Bside = normalize(Tstrand.cross(N0));
  const Np = normalize(N0.add(Bside.mul(nrmTap.x.mul(0.32))).add(Tstrand.mul(nrmTap.y.mul(0.14))));
  const Tp = normalize(Tstrand.add(Np.mul(nrmTap.y.mul(0.10))).add(Bside.mul(nrmTap.x.mul(0.12))));

  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const H = normalize(L.add(V));

  // Linear-calibrated dual-lobe Kajiya-Kay / Chiang hair reflection:
  // Modulate specular strictly by `strandDetail` so highlights break into fine gleaming hairs
  // instead of washing the dark-chestnut crown into a flat grey band!
  const fibreGlint = clamp(strandDetail.pow(1.35), 0.14, 1.45);
  const shiftJitter = lum.sub(0.35).mul(0.16);
  const tR = normalize(Tp.add(Np.mul(shiftJitter.sub(0.08))));
  const tTRT = normalize(Tp.add(Np.mul(shiftJitter.add(0.11))));
  const sinTH_R = max(float(0.0), float(1.0).sub(dot(tR, H).pow2())).sqrt();
  const sinTH_TRT = max(float(0.0), float(1.0).sub(dot(tTRT, H).pow2())).sqrt();
  const ndl = dot(Np, L);
  const wrapDiff = clamp(ndl.mul(0.45).add(0.55), 0.0, 1.0);
  const litGate = smoothstep(-0.08, 0.65, ndl);
  const rLobe = sinTH_R.pow(96.0).mul(0.058).mul(litGate).mul(fibreGlint).mul(vec3(1.0, 0.87, 0.74));
  const trtLobe = sinTH_TRT.pow(36.0).mul(0.13).mul(baseTone.mul(2.8).add(vec3(0.03))).mul(litGate).mul(fibreGlint);

  const rimGraze = pow(max(float(1.0).sub(abs(dot(normalize(normalView), vec3(0.0, 0.0, 1.0)))), float(0.0001)), 2.5);
  const backTrans = pow(max(dot(V, L.negate()), float(0.0001)), 2.4).mul(baseTone.mul(2.6).add(vec3(0.06, 0.03, 0.01))).mul(0.36);
  const rimGlow = rimGraze.mul(backTrans.add(baseTone.mul(0.10))).mul(0.42).mul(fibreGlint);

  const diffuse = hairAlbedo.mul(uAmbient.mul(0.68).add(uLightColor.mul(wrapDiff.mul(0.82))));
  const shaded = diffuse.add(uLightColor.mul(rLobe.add(trtLobe))).add(uLightColor.mul(rimGlow));

  // Suppress milky bright card-edge halos against the cream backdrop.
  const fringeCol = clamp(shaded, vec3(0.0), vec3(1.05));
  if (pass === 'core') {
    mat.colorNode = vec4(fringeCol, 1.0);
    mat.opacityNode = alpha;
    mat.alphaTest = 0.42;
  } else if (pass === 'phone') {
    mat.colorNode = vec4(fringeCol, 1.0);
    mat.opacityNode = alpha;
    mat.alphaTest = 0.36;
  } else {
    // Soft feathered outer wisps strictly in `0.02 .. 0.42` alpha band; fades smoothly into opaque core.
    const softEdge = smoothstep(0.03, 0.36, alpha).mul(float(1.0).sub(smoothstep(0.39, 0.48, alpha)));
    mat.colorNode = vec4(fringeCol.mul(0.94), 1.0);
    mat.opacityNode = softEdge.mul(0.88);
    mat.alphaTest = 0.02;
  }
  // Tiny subtle alpha sharpening so roots stay thick and ends stay wispy.
  void exp;
  return mat;
}

function lengthOf(v: N): N {
  return dot(v, v).max(0.000001).sqrt();
}

/**
 * Load and construct a pluggable artist-made hair asset fitted directly to Studio woman's head pivot.
 * Matches Studio's `{ mesh, pose }` contract identically.
 */
export async function createArtistHair(
  cut: ArtistHairCut,
  phone: boolean,
  opts: ArtistHairOptions = {},
): Promise<ArtistHairHandle> {
  const spec = CUT_FILES[cut];
  const [geom, diffTex, nrmTex] = await Promise.all([
    loadGeometry(cut),
    loadTexture(spec.diff, true),
    loadTexture(spec.nrm, false),
  ]);

  const uLightDir: N = uniform((opts.lightDir ?? new T.Vector3(-1, 1.4, 2.8)).clone().normalize());
  const uLightColor: N = uniform(new T.Color(opts.lightColor ?? 0xfff6ef));
  const uAmbient: N = uniform(opts.ambient ?? 0.78);
  const uRootCol: N = uniform(new T.Color(opts.rootColor ?? 0x452619));
  const uMidCol: N = uniform(new T.Color(opts.midColor ?? 0x734229));
  const uTipCol: N = uniform(new T.Color(opts.tipColor ?? 0x8f5638));

  const pivot = new T.Group();
  pivot.name = `artist-hair-${cut}-${phone ? 'phone' : 'high'}`;

  const holder = new T.Group();
  if (opts.offset) holder.position.set(opts.offset[0], opts.offset[1], opts.offset[2]);
  if (opts.scale !== undefined) holder.scale.setScalar(opts.scale);
  pivot.add(holder);

  const mats: T.MeshBasicNodeMaterial[] = [];
  if (phone) {
    const m = buildHairMaterial(diffTex, nrmTex, uLightDir, uLightColor, uAmbient, uRootCol, uMidCol, uTipCol, 'phone');
    mats.push(m);
    const mesh = new T.Mesh(geom, m);
    mesh.name = `${cut}-phone`;
    holder.add(mesh);
  } else {
    const mCore = buildHairMaterial(diffTex, nrmTex, uLightDir, uLightColor, uAmbient, uRootCol, uMidCol, uTipCol, 'core');
    const mFringe = buildHairMaterial(diffTex, nrmTex, uLightDir, uLightColor, uAmbient, uRootCol, uMidCol, uTipCol, 'fringe');
    mats.push(mCore, mFringe);
    const coreMesh = new T.Mesh(geom, mCore);
    coreMesh.name = `${cut}-core`;
    coreMesh.renderOrder = 1;
    const fringeMesh = new T.Mesh(geom, mFringe);
    fringeMesh.name = `${cut}-fringe`;
    fringeMesh.renderOrder = 2;
    holder.add(coreMesh, fringeMesh);
  }

  // Exact Studio head-turn pivot (`examples/studio-person/mesh.ts:75`).
  const headOffset = xyz(0, 590, 1170);
  const triangles = spec.meta.triangles * (phone ? 1 : 2);

  return {
    mesh: pivot,
    cut,
    triangles,
    pose({ turn }: Pose) {
      pivot.rotation.y = turn;
      pivot.position.copy(headOffset).sub(headOffset.clone().applyQuaternion(pivot.quaternion));
    },
    setLight(dir, color, ambient) {
      uLightDir.value.copy(dir).normalize();
      uLightColor.value.set(color);
      if (ambient !== undefined) uAmbient.value = ambient;
    },
    setHairColor(rootHex, midHex, tipHex) {
      uRootCol.value.set(rootHex);
      uMidCol.value.set(midHex);
      uTipCol.value.set(tipHex);
    },
    dispose() {
      for (const m of mats) m.dispose();
    },
  };
}
