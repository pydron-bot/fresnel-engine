/**
 * Job 204 B: Upgraded hair material & 3D single-hair hairline built on top of
 * `examples/studio-person/`'s exact chestnut bob silhouette (read-only import).
 *
 * Implements:
 *   - Pixel-coverage strand shading (fwidth-normalized fibre fraction + alphaToCoverage
 *     so ends and edges stay soft without shimmering/flickering).
 *   - Light passing through hair (Karis 2016 approximation to Marschner R / TT / TRT
 *     using actual per-lock tangent vectors `aHairTangent`).
 *   - Real 3D tapered hairline fibres growing from the scalp part and temples along
 *     `scalp()` (merged into the SAME draw call — zero extra draws on Phone!).
 */
import * as T from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fwidth,
  max,
  mix,
  modelWorldMatrix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { scalp } from '../studio-person/head';
import { hair as buildStudioHair } from '../studio-person/hair';
import { smooth } from '../studio-person/mesh';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface WardrobeHairHandle {
  readonly mesh: T.Mesh;
  readonly restPositions: Float32Array;
  setLight(dir: T.Vector3, color: T.ColorRepresentation, ambient: number): void;
  setSway(seconds: number, mode: string): void;
  dispose(): void;
}

/** Generate clean 3D single-hair strands growing from `scalp()` across part, forehead, and temples. */
function buildHairlineStrands(phone: boolean): {
  pos: number[];
  nrm: number[];
  uv: number[];
  col: number[];
  tan: number[];
  role: number[];
  idx: number[];
} {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvs: number[] = [];
  const col: number[] = [];
  const tan: number[] = [];
  const role: number[] = [];
  const idx: number[] = [];

  let seed = 20499;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const strandCount = phone ? 84 : 210;
  const segs = phone ? 4 : 6;

  for (let i = 0; i < strandCount; i++) {
    const isPartCross = i < Math.floor(strandCount * 0.25);
    const side = i % 2 === 0 ? 1 : -1;
    let sStart: number;
    let yStart: number;
    let lenS: number;
    let dropY: number;
    let widthBase: number;

    if (isPartCross) {
      // Fine delicate wisps crossing the narrow center part right along the scalp edge (NO bangs!).
      sStart = side * (3 + rnd() * 22);
      yStart = 115 + rnd() * 72;
      lenS = -side * (16 + rnd() * 34);
      dropY = 12 + rnd() * 28;
      widthBase = phone ? 0.00075 : 0.00048;
    } else {
      // Trace studio's exact hairline edge (`y = 174 + 34*u + max(0,(u-0.6)/0.4)^1.52 * 273`)
      // growing UP and OUT toward the locks & temples, lying flat on skin!
      const f = rnd();
      const tTemple = Math.max(0, (f - 0.6) / 0.4);
      const edgeY = 174 + 10 * Math.sin(f * 8) + 12 * Math.cos(f * 5) + 34 * f + Math.pow(tTemple, 1.52) * 273;
      sStart = side * (16 + f * 204);
      yStart = edgeY - 8 + (rnd() - 0.5) * 18;
      // Sweep UP/OUT along the lock flow (negative dy rises toward crown!), never dangling onto forehead!
      lenS = side * (18 + rnd() * 38) * (1 - 0.45 * tTemple);
      dropY = -(24 + rnd() * 52) * (1 - 0.72 * tTemple) + 10 * tTemple;
      widthBase = phone ? 0.00080 : 0.00050;
    }

    const base = pos.length / 3;
    const pts: T.Vector3[] = [];
    const nrms: T.Vector3[] = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const bow = Math.sin(t * Math.PI) * (isPartCross ? 4 : 7) * (rnd() > 0.5 ? 1 : 0.6);
      const s = sStart + lenS * t;
      const y = yStart + dropY * Math.pow(t, 1.1) - bow * (1 - Math.abs(sStart) / 230);
      const p = scalp(Math.max(-226, Math.min(226, s)), Math.max(54, Math.min(620, y)));
      const Ndir = new T.Vector3(p.x, p.y * 0.4 + 0.02, p.z + 0.025).normalize();
      // Hug skin smoothly (0.3 mm at root -> 1.1 mm tucking under main locks!).
      const lift = 0.00035 + t * t * 0.0009;
      p.addScaledVector(Ndir, lift);
      pts.push(p);
      nrms.push(Ndir);
    }

    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const p = pts[k];
      const Ndir = nrms[k];
      const pPrev = pts[Math.max(0, k - 1)];
      const pNext = pts[Math.min(segs, k + 1)];
      const tg = pNext.clone().sub(pPrev).normalize();
      const sideVec = new T.Vector3().crossVectors(tg, Ndir).normalize();
      const halfW = widthBase * (1 - t * 0.78);
      const shade = 0.78 + 0.22 * rnd();
      for (const sgn of [-1, 1]) {
        const vp = p.clone().addScaledVector(sideVec, sgn * halfW);
        pos.push(vp.x, vp.y, vp.z);
        nrm.push(Ndir.x, Ndir.y, Ndir.z);
        uvs.push(sgn * 0.5 + 0.5, 1 - t);
        col.push(shade, shade, shade);
        tan.push(tg.x, tg.y, tg.z);
        role.push(1.0); // single hairline strand
      }
      if (k < segs) {
        const a = base + k * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  return { pos, nrm, uv: uvs, col, tan, role, idx };
}

/** Merge her original `70 E` wave geometry with tangent vectors + our 3D single-hair hairline strands. */
export function createWardrobeHair(phone: boolean, streetMode = true): WardrobeHairHandle {
  const basePiece = buildStudioHair(phone, streetMode);
  const srcGeo = basePiece.mesh.geometry;
  const srcPos = srcGeo.attributes.position as T.BufferAttribute;
  const srcNrm = srcGeo.attributes.normal as T.BufferAttribute;
  const srcUv = srcGeo.attributes.uv as T.BufferAttribute;
  const srcCol = srcGeo.attributes.color as T.BufferAttribute;
  const srcIdx = srcGeo.index!;
  const baseCount = srcPos.count;

  // Estimate per-vertex hair tangent along UV `v` direction (`dv < 0` runs root -> tip).
  const srcTan = new Float32Array(baseCount * 3);
  const pA = new T.Vector3();
  const pB = new T.Vector3();
  const pC = new T.Vector3();
  const e1 = new T.Vector3();
  const e2 = new T.Vector3();
  const tDir = new T.Vector3();
  for (let i = 0; i < srcIdx.count; i += 3) {
    const a = srcIdx.getX(i);
    const b = srcIdx.getX(i + 1);
    const c = srcIdx.getX(i + 2);
    pA.fromBufferAttribute(srcPos, a);
    pB.fromBufferAttribute(srcPos, b);
    pC.fromBufferAttribute(srcPos, c);
    const du1 = srcUv.getX(b) - srcUv.getX(a);
    const dv1 = srcUv.getY(b) - srcUv.getY(a);
    const du2 = srcUv.getX(c) - srcUv.getX(a);
    const dv2 = srcUv.getY(c) - srcUv.getY(a);
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-8) continue;
    e1.subVectors(pB, pA);
    e2.subVectors(pC, pA);
    // Tangent along `-v` (root -> tip).
    tDir.set(
      (du2 * e1.x - du1 * e2.x) / det,
      (du2 * e1.y - du1 * e2.y) / det,
      (du2 * e1.z - du1 * e2.z) / det,
    );
    const tl = tDir.length();
    if (tl < 1e-6) continue;
    tDir.multiplyScalar(1 / tl);
    for (const vi of [a, b, c]) {
      srcTan[vi * 3] += tDir.x;
      srcTan[vi * 3 + 1] += tDir.y;
      srcTan[vi * 3 + 2] += tDir.z;
    }
  }
  for (let i = 0; i < baseCount; i++) {
    const l = Math.hypot(srcTan[i * 3], srcTan[i * 3 + 1], srcTan[i * 3 + 2]);
    if (l > 1e-5) {
      srcTan[i * 3] /= l;
      srcTan[i * 3 + 1] /= l;
      srcTan[i * 3 + 2] /= l;
    } else {
      srcTan[i * 3 + 1] = -1;
    }
  }

  const hl = buildHairlineStrands(phone);
  // Build ONLY main waves inside the `alphaToCoverage` draw; single-hair hairline wisps go in a
  // soft alpha-blended child mesh so thin fibres taper smoothly instead of clipping into dark razor strokes!
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(srcPos.array as Float32Array), 3));
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(srcNrm.array as Float32Array), 3));
  geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(srcUv.array as Float32Array), 2));
  geo.setAttribute('color', new T.BufferAttribute(new Float32Array(srcCol.array as Float32Array), 3));
  geo.setAttribute('aHairTan', new T.BufferAttribute(srcTan, 3));
  geo.setIndex(srcIdx.clone());

  const srcMat = basePiece.mesh.material as T.MeshStandardMaterial;
  const hairTex = srcMat.map!;

  const uLightDir: N = uniform(new T.Vector3(-1, 1.4, 2.8).normalize());
  const uLightColor: N = uniform(new T.Color(0xfff6ef));
  const uAmbient: N = uniform(0.75);

  const aTan: N = attribute('aHairTan', 'vec3');
  const aCol: N = attribute('color', 'vec3');
  const q: N = uv();

  // ---- Pixel-coverage strand alpha (Studio feathered ends + fwidth anti-aliased edge fraction) ----
  const texRgba: N = texture(hairTex, q);
  const texSample: N = texRgba.rgb;
  const pxU: N = fwidth(q.x);
  const fibreAntiAlias: N = smoothstep(0.02, 0.30, pxU);
  const coverage: N = clamp(mix(texRgba.a, max(texRgba.a, float(0.62)).mul(step(0.20, texRgba.a)), fibreAntiAlias.mul(0.28)), 0, 1);

  // ---- Marschner R / TT / TRT approximation (Karis 2016) — warm natural chestnut, zero glare blowout! ----
  const basePigment: N = texSample.mul(aCol).mul(0.96);
  const strandT: N = normalize(modelWorldMatrix.mul(vec4(aTan, 0)).xyz);
  const V: N = normalize(cameraPosition.sub(positionWorld));
  const L: N = normalize(uLightDir);
  const Nn: N = normalize(normalWorld);

  const sinTL: N = clamp(dot(strandT, L), -0.99, 0.99);
  const sinTV: N = clamp(dot(strandT, V), -0.99, 0.99);
  const cosTL: N = max(float(0.05), float(1).sub(sinTL.mul(sinTL)).sqrt());
  const cosTV: N = max(float(0.05), float(1).sub(sinTV.mul(sinTV)).sqrt());
  const halfSin: N = sinTL.add(sinTV);
  const lobe = (shift: number, width: number, x: N): N =>
    exp(pow(x.sub(shift).div(width), 2).negate());

  // R: gentle warm-tinted cuticle glint (subdued in night/evening).
  const R: N = lobe(-0.10, 0.30, halfSin).mul(0.08).mul(mix(vec3(1.0, 0.85, 0.72), uLightColor, 0.35));
  // TT: warm amber-chestnut light passing THROUGH strictly backlit locks (never lifts unlit rear view to light brown!).
  const backAlign: N = pow(max(dot(V, L.negate()), float(0)), 2.8);
  const rimEdge: N = pow(max(float(1).sub(abs(dot(Nn, V))), float(0)), 2.4).mul(smoothstep(0.15, 0.75, dot(V, L.negate())));
  const ttTint: N = vec3(0.30, 0.12, 0.042);
  const TT: N = ttTint.mul(backAlign.mul(0.95).add(rimEdge.mul(0.35))).mul(cosTL.mul(0.6).add(0.4)).mul(uLightColor).mul(0.65);
  // TRT: subtle warm chestnut internal bounce.
  const trtTint: N = pow(max(basePigment, vec3(0.005)), vec3(0.78)).mul(vec3(1.18, 0.76, 0.48));
  const TRT: N = trtTint.mul(lobe(0.14, 0.32, halfSin)).mul(0.16).mul(uLightColor).mul(cosTV.mul(0.5).add(0.5));

  const rootAO: N = mix(float(0.76), float(1.0), smoothstep(0.48, 0.98, float(1).sub(q.y)));
  const diffuseWrap: N = clamp(dot(Nn, L).mul(0.55).add(0.45), 0, 1);
  const litHair: N = basePigment.mul(rootAO).mul(uLightColor.mul(diffuseWrap.mul(0.78)).add(uAmbient.mul(0.68)))
    .add(R.add(TT).add(TRT).mul(rootAO));

  const mat = new T.NodeMaterial();
  mat.name = 'wardrobe-hair-marschner';
  mat.side = T.DoubleSide;
  mat.alphaTest = 0.34;
  mat.alphaToCoverage = true;
  mat.colorNode = clamp(litHair, vec3(0), vec3(2.0));
  mat.opacityNode = coverage;

  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'Wardrobe hair (Marschner)';

  // Soft alpha-blended 3D hairline wisps (tucked cleanly into `roots` edge, zero hard razor edges!).
  const wispGeo = new T.BufferGeometry();
  wispGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(hl.pos), 3));
  wispGeo.setAttribute('normal', new T.BufferAttribute(new Float32Array(hl.nrm), 3));
  wispGeo.setAttribute('uv', new T.BufferAttribute(new Float32Array(hl.uv), 2));
  wispGeo.setIndex(new T.BufferAttribute(new Uint32Array(hl.idx), 1));
  const wispMat = new T.NodeMaterial();
  wispMat.name = 'wardrobe-hairline-wisps';
  wispMat.side = T.DoubleSide;
  wispMat.transparent = true;
  wispMat.depthWrite = false;
  const wq: N = uv();
  const wFade: N = smoothstep(1.0, 0.25, abs(wq.x.sub(0.5)).mul(2.0))
    .mul(smoothstep(0.0, 0.35, wq.y))
    .mul(smoothstep(0.0, 0.40, float(1).sub(wq.y)));
  wispMat.colorNode = vec3(0.095, 0.048, 0.028).mul(uLightColor.mul(0.55).add(uAmbient.mul(0.65)));
  wispMat.opacityNode = wFade.mul(0.32);
  const wisps = new T.Mesh(wispGeo, wispMat);
  wisps.name = 'Hairline wisps';
  mesh.add(wisps);

  const restPositions = (geo.attributes.position.array as Float32Array).slice();

  return {
    mesh,
    restPositions,
    setLight(dir, color, ambient) {
      uLightDir.value.copy(dir).normalize();
      uLightColor.value.set(color);
      uAmbient.value = ambient;
    },
    setSway(seconds, mode) {
      if (mode === 'Rest') return;
      const swing = Math.sin(seconds * (mode === 'Run' ? 10 : 6.28)) * (mode === 'Idle' ? 0.001 : 0.008);
      const attr = geo.attributes.position as T.BufferAttribute;
      for (let i = 0; i < baseCount; i++) {
        const t = 1 - smooth(restPositions[i * 3 + 1], -0.14, 0);
        attr.setX(i, restPositions[i * 3] + t * t * swing);
      }
      attr.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      wispGeo.dispose();
      wispMat.dispose();
      srcGeo.dispose();
      srcMat.dispose();
    },
  };
}
