/**
 * Clean, smooth tailored portrait bust shirt & fitted neckline wrapped tightly to MHR's actual
 * neck, collarbone, and naturally sloping shoulder silhouette (ZERO jagged triangles, ZERO boxy
 * mannequin corners, ZERO protruding neck spikes!).
 */
import * as THREE from 'three/webgpu';
import { attribute, float, mx_noise_float, positionLocal, uniform, varying, vec3, vec4 } from 'three/tsl';

export interface PlainShirtOptions {
  readonly color?: THREE.ColorRepresentation;
  readonly isMale?: boolean;
  /** Fitted neckline exposing graceful neck & collarbones on portraits (always clothed). */
  readonly neckline?: 'scoop' | 'crew' | 'open';
  /** Natural shoulder width multiplier (e.g. `0.88` for slimmer natural female shoulders). */
  readonly shoulderSlim?: number;
}

export interface PlainShirtHandle {
  readonly group: THREE.Group;
  readonly triangles: number;
  setColor(hex: THREE.ColorRepresentation): void;
  dispose(): void;
}

/**
 * Smooth neckline height `y` (meters, eye midpoint = `0`) around the base of the neck / upper chest.
 */
export function crewNeckY(x: number, z: number, isMale: boolean, neckline: 'scoop' | 'crew' | 'open' = isMale ? 'open' : 'scoop'): number {
  const frontFactor = Math.max(0, Math.min(1, (z + 0.015) / 0.095));
  const cX = Math.max(0, 1 - Math.abs(x) / 0.092);
  if (neckline === 'scoop') {
    return -0.146 - 0.032 * frontFactor * Math.sin(cX * Math.PI * 0.5) + 0.004 * (1 - frontFactor);
  }
  if (neckline === 'open') {
    return -0.140 - 0.026 * frontFactor * Math.sin(cX * Math.PI * 0.5) + 0.006 * (1 - frontFactor);
  }
  return -0.128 - 0.020 * frontFactor * Math.sin(cX * Math.PI * 0.5) + 0.005 * (1 - frontFactor);
}

/**
 * Extract the exact MHR cross-sectional radius across azimuths and rows below the neckline,
 * then construct ONE continuous, smooth, seam-free draped top with sloping human shoulders.
 */
export function buildPlainShirt(skinGeometry: THREE.BufferGeometry, opts: PlainShirtOptions = {}): PlainShirtHandle {
  const isMale = Boolean(opts.isMale);
  const neckline = opts.neckline ?? (isMale ? 'open' : 'scoop');
  const shSlim = opts.shoulderSlim ?? (isMale ? 0.96 : 0.88);
  const baseColor = new THREE.Color(opts.color ?? (isMale ? 0x353b44 : 0x5c6d7a));
  const posAttr = skinGeometry.getAttribute('position') as THREE.BufferAttribute;
  const vn = posAttr.count;

  // Measure actual neck center right below the jawline.
  let nCx = 0, nCz = 0, nCnt = 0;
  for (let i = 0; i < vn; i++) {
    const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
    if (y > -0.150 && y < -0.125 && Math.abs(x) < 0.088 && z > -0.075 && z < 0.072) {
      nCx += x; nCz += z; nCnt++;
    }
  }
  const neckX = nCnt ? nCx / nCnt : 0;
  const neckZ = nCnt ? nCz / nCnt : 0.002;

  // Sample actual MHR radial envelope in azimuth bins across Y bands (`-0.140` down to `-0.240`).
  const segs = 64;
  const rows = 22;
  const yBands = 8;
  const yTop = -0.134;
  const yBot = -0.240;
  const rawR = new Float32Array(yBands * segs);
  const shTopY = new Float32Array(segs).fill(-0.185);
  for (let i = 0; i < vn; i++) {
    const x = posAttr.getX(i) - neckX;
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i) - neckZ;
    if (y > yTop + 0.012 || y < yBot - 0.025) continue;
    const r = Math.hypot(x, z);
    if (r < 0.04) continue;
    const a = Math.atan2(z, x); // -PI..PI
    const s = ((Math.floor(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * segs)) + segs) % segs;
    // Record highest bare deltoid/shoulder point outside the collar (`r > 0.095`) so fabric always sits OVER skin!
    if (r > 0.095 && y > shTopY[s] && y < -0.130) shTopY[s] = y;
    const b = Math.max(0, Math.min(yBands - 1, Math.round(((yTop - y) / (yTop - yBot)) * (yBands - 1))));
    const idx = b * segs + s;
    if (r > rawR[idx]) rawR[idx] = r;
  }
  // Fill any empty bins gently from neighboring azimuths/bands & smooth slightly.
  const smoothR = new Float32Array(yBands * segs);
  for (let b = 0; b < yBands; b++) {
    const bt = b / (yBands - 1);
    const fallbackX = (0.080 + ((isMale ? 0.220 : 0.194) * shSlim - 0.080) * Math.pow(bt, 0.72));
    const fallbackZ = 0.068 + ((isMale ? 0.106 : 0.095) - 0.068) * Math.pow(bt, 0.72);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      let sum = 0, wsum = 0;
      for (let db = -1; db <= 1; db++) {
        const nb = Math.max(0, Math.min(yBands - 1, b + db));
        for (let ds = -2; ds <= 2; ds++) {
          const ns = (s + ds + segs) % segs;
          const v = rawR[nb * segs + ns];
          if (v > 0.04) {
            const w = db === 0 && ds === 0 ? 3 : 1;
            sum += v * w; wsum += w;
          }
        }
      }
      const fb = Math.hypot(Math.cos(a) * fallbackX, Math.sin(a) * fallbackZ);
      smoothR[b * segs + s] = wsum > 0 ? Math.max(sum / wsum, fb * 0.90) : fb;
    }
  }

  const pos: number[] = [];
  const uvs: number[] = [];
  const colTrim: number[] = [];
  const idx: number[] = [];
  const sampleMhrR = (y: number, s: number): number => {
    const bf = Math.max(0, Math.min(yBands - 1.001, ((yTop - y) / (yTop - yBot)) * (yBands - 1)));
    const b0 = Math.floor(bf), b1 = Math.min(yBands - 1, b0 + 1), tb = bf - b0;
    return smoothR[b0 * segs + s] * (1 - tb) + smoothR[b1 * segs + s] * tb;
  };

  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const armRoll = Math.max(0, (t - 0.65) / 0.35);
    for (let s = 0; s < segs; s++) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const estRimY = crewNeckY(neckX + ca * 0.088, neckZ + sa * 0.072, isMale, neckline);
      // Cover MHR's outer shoulder ridge (`shTopY[s] + 0.008`) completely on the top sleeve rows!
      const sideMask = Math.pow(Math.abs(ca), 1.4);
      const topClearY = estRimY * (1 - sideMask) + Math.max(estRimY, shTopY[s] + 0.005) * sideMask;
      const py = topClearY - t * 0.205 - Math.pow(Math.abs(ca), 2.0) * 0.018 * t;
      const mhrR = sampleMhrR(py, s);
      // Always stay strictly OUTSIDE MHR deltoid/chest skin (ZERO poke-through!).
      const maxNearR = Math.max(
        mhrR,
        sampleMhrR(py + 0.014, s),
        sampleMhrR(py - 0.014, s),
      );
      const drapeEase = 0.0115 * (1 - Math.exp(-t * 8)) + 0.003 * Math.sin(a * 6 + t * 2) * t;
      const hemOffset = r === 0 ? -0.0018 : r === 1 ? 0.0065 : drapeEase + 0.0065;
      const softWaist = -armRoll * armRoll * 0.004 * Math.abs(ca);
      const rad = Math.max(0.074, maxNearR + hemOffset + softWaist);
      pos.push(neckX + ca * rad, py, neckZ + sa * rad);
      uvs.push(u, t);
      colTrim.push(r === 0 ? 0.86 : r === 1 ? 0.94 : 1.0);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + s2;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + s2;
      idx.push(a, c, b, b, c, d);
    }
  }
  const botCenter = pos.length / 3;
  pos.push(neckX, -0.358, neckZ);
  uvs.push(0.5, 1.0);
  colTrim.push(0.75);
  const lastRow = rows * segs;
  for (let s = 0; s < segs; s++) {
    const s2 = (s + 1) % segs;
    idx.push(lastRow + s, botCenter, lastRow + s2);
  }

  const shirtGeo = new THREE.BufferGeometry();
  shirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shirtGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shirtGeo.setAttribute('aTrim', new THREE.Float32BufferAttribute(colTrim, 1));
  shirtGeo.setIndex(idx);
  shirtGeo.computeVertexNormals();

  // Matte cotton jersey with woven micro-grain & subtle stitched collar shading.
  const uShirtCol = uniform(new THREE.Color().copy(baseColor));
  const weave = mx_noise_float(positionLocal.mul(vec3(260, 48, 260))).mul(0.042)
    .add(mx_noise_float(positionLocal.mul(vec3(42, 240, 42)).add(3.1)).mul(0.032));
  const foldAO = mx_noise_float(positionLocal.mul(vec3(18, 12, 18)).add(11.3)).mul(0.055);
  const vTrim = varying(attribute('aTrim', 'float'));

  const shirtMat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  shirtMat.name = 'face-close-plain-shirt';
  shirtMat.colorNode = vec4(uShirtCol.mul(float(1.0).add(weave).sub(foldAO)).mul(vTrim), 1.0);
  shirtMat.roughnessNode = float(0.92);
  shirtMat.metalnessNode = float(0.0);

  const group = new THREE.Group();
  group.name = 'face-close-shirt';
  const bodyMesh = new THREE.Mesh(shirtGeo, shirtMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  return {
    group,
    triangles: Math.floor(idx.length / 3),
    setColor(hex: THREE.ColorRepresentation) {
      uShirtCol.value.set(hex);
    },
    dispose() {
      shirtGeo.dispose();
      shirtMat.dispose();
    },
  };
}
