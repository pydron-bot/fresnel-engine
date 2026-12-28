/**
 * Job 178 — Plain knitted cotton crew-neck shirt derived directly from the MHR head/shoulder mesh
 * so there are NEVER cut-off bare shoulder triangles from front, three-quarter, or back views.
 */
import * as THREE from 'three/webgpu';
import { float, mx_noise_float, positionLocal, uniform, vec3, vec4 } from 'three/tsl';

export interface PlainShirtOptions {
  readonly color?: THREE.ColorRepresentation;
  readonly isMale?: boolean;
}

export interface PlainShirtHandle {
  readonly group: THREE.Group;
  readonly triangles: number;
  setColor(hex: THREE.ColorRepresentation): void;
  dispose(): void;
}

/**
 * Smooth crew-neck collar height `y` (meters, eye midpoint = `0`) around the base of the neck.
 * Dips lower across the front collarbone (`+Z`) and rises gently across the nape (`-Z`).
 */
export function crewNeckY(x: number, z: number, isMale: boolean): number {
  const drop = isMale ? 0.020 : 0.012;
  const frontFactor = Math.max(0, Math.min(1, (z + 0.02) / 0.11));
  const sideDip = Math.max(0, 1 - Math.abs(x) / 0.095);
  return -0.118 - drop * (0.3 + 0.7 * frontFactor) - 0.026 * frontFactor * sideDip * sideDip + 0.006 * (1 - frontFactor);
}

/**
 * Extract the MHR torso/shoulder surface beneath the crew-neck curve, offset it gently outward
 * along smooth normals, close the sleeve/hem boundaries downward smoothly, and add a ribbed collar ring.
 */
export function buildPlainShirt(skinGeometry: THREE.BufferGeometry, opts: PlainShirtOptions = {}): PlainShirtHandle {
  const isMale = Boolean(opts.isMale);
  const baseColor = new THREE.Color(opts.color ?? (isMale ? 0x353b44 : 0x4d5d6b));
  const posAttr = skinGeometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = skinGeometry.getAttribute('normal') as THREE.BufferAttribute;
  const idxAttr = skinGeometry.getIndex();
  const vn = posAttr.count;

  // 1) Keep triangles strictly intersecting the shirt zone beneath the collar line.
  const keepTri = (a: number, b: number, c: number): boolean => {
    const ya = posAttr.getY(a), yb = posAttr.getY(b), yc = posAttr.getY(c);
    const xa = posAttr.getX(a), xb = posAttr.getX(b), xc = posAttr.getX(c);
    const za = posAttr.getZ(a), zb = posAttr.getZ(b), zc = posAttr.getZ(c);
    const mx = (xa + xb + xc) / 3;
    const my = (ya + yb + yc) / 3;
    const mz = (za + zb + zc) / 3;
    if (my > -0.102) return false;
    return my < crewNeckY(mx, mz, isMale) + 0.008;
  };

  const outPos: number[] = [];
  const outIdx: number[] = [];
  const remap = new Int32Array(vn).fill(-1);
  const addVert = (i: number): number => {
    const ex = remap[i];
    if (ex >= 0) return ex;
    const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
    const nx = normAttr.getX(i), ny = normAttr.getY(i), nz = normAttr.getZ(i);
    const nLen = Math.hypot(nx, ny, nz) || 1;
    // Slight natural cloth loft: tighter at collar (3.2 mm), looser over chest & shoulders (5.5–8 mm).
    const collarY = crewNeckY(x, z, isMale);
    const distDown = Math.max(0, collarY - y);
    const loft = 0.0034 + Math.min(0.0055, distDown * 0.065);
    const vx = x + (nx / nLen) * loft;
    const vy = Math.min(y + (ny / nLen) * loft, collarY + 0.0015);
    const vz = z + (nz / nLen) * loft;
    const id = outPos.length / 3;
    outPos.push(vx, vy, vz);
    remap[i] = id;
    return id;
  };

  if (idxAttr) {
    for (let i = 0; i < idxAttr.count; i += 3) {
      const a = idxAttr.getX(i), b = idxAttr.getX(i + 1), c = idxAttr.getX(i + 2);
      if (!keepTri(a, b, c)) continue;
      outIdx.push(addVert(a), addVert(b), addVert(c));
    }
  }

  // 2) Smoothly extend a closed portrait bust shell underneath (tucked cleanly inside MHR shoulders — zero side fins!).
  const bustRings = 10;
  const bustSegs = 40;
  let maxHalfX = 0.210, minZ = -0.105, maxZ = 0.095;
  for (let i = 0; i < outPos.length; i += 3) {
    if (outPos[i + 1] < -0.19 && outPos[i + 1] > -0.25) {
      maxHalfX = Math.max(maxHalfX, Math.abs(outPos[i]));
      minZ = Math.min(minZ, outPos[i + 2]);
      maxZ = Math.max(maxZ, outPos[i + 2]);
    }
  }
  const rxTop = maxHalfX * 0.90;
  const cz = (minZ + maxZ) * 0.5;
  const rzTop = Math.max(0.090, (maxZ - minZ) * 0.45);
  const yStart = -0.232;
  const yEnd = -0.355;

  const baseRingVert = outPos.length / 3;
  for (let r = 0; r <= bustRings; r++) {
    const t = r / bustRings;
    const y = yStart + (yEnd - yStart) * t;
    const sx = rxTop * (1.0 - 0.10 * t * t);
    const sz = rzTop * (1.0 - 0.06 * t);
    for (let s = 0; s < bustSegs; s++) {
      const a = (s / bustSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78) * sx;
      const pz = cz + Math.sign(sa) * Math.pow(Math.abs(sa), 0.88) * sz;
      const fold = (Math.sin(a * 7 + t * 1.4) * 0.0018 + Math.sin(a * 11 - t * 2.1) * 0.0010) * t;
      outPos.push(px + ca * fold, y, pz + sa * fold);
    }
  }
  for (let r = 0; r < bustRings; r++) {
    for (let s = 0; s < bustSegs; s++) {
      const s2 = (s + 1) % bustSegs;
      const a = baseRingVert + r * bustSegs + s;
      const b = baseRingVert + r * bustSegs + s2;
      const c = baseRingVert + (r + 1) * bustSegs + s;
      const d = baseRingVert + (r + 1) * bustSegs + s2;
      outIdx.push(a, c, b, b, c, d);
    }
  }
  const capCenter = outPos.length / 3;
  outPos.push(0, yEnd, cz);
  const lastRow = baseRingVert + bustRings * bustSegs;
  for (let s = 0; s < bustSegs; s++) {
    const s2 = (s + 1) % bustSegs;
    outIdx.push(lastRow + s, capCenter, lastRow + s2);
  }

  const shirtGeo = new THREE.BufferGeometry();
  shirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  shirtGeo.setIndex(outIdx);
  shirtGeo.computeVertexNormals();

  // 3) Smooth oval ribbed crew-neck collar hugging the actual neck cylinder cleanly (zero chin-kink!).
  const collarPts: THREE.Vector3[] = [];
  const collarSegs = 48;
  let nCx = 0, nCz = 0, nRx = 0, nCnt = 0;
  for (let i = 0; i < vn; i++) {
    const y = posAttr.getY(i), z = posAttr.getZ(i), x = posAttr.getX(i);
    // Strict lower-neck band (well below chin bottom ~y=-0.095).
    if (y > -0.122 && y < -0.106 && Math.abs(x) < 0.085 && z > -0.068 && z < 0.062) {
      nCx += x; nCz += z; nCnt++;
    }
  }
  const neckCenterX = nCnt ? nCx / nCnt : 0;
  const neckCenterZ = nCnt ? nCz / nCnt : 0.004;
  for (let i = 0; i < vn; i++) {
    const y = posAttr.getY(i), x = posAttr.getX(i) - neckCenterX, z = posAttr.getZ(i) - neckCenterZ;
    if (y > -0.120 && y < -0.108 && Math.abs(x) > 0.042 && Math.abs(z) < 0.025) nRx = Math.max(nRx, Math.abs(x));
  }
  const rxCollar = Math.max(isMale ? 0.062 : 0.052, Math.min(isMale ? 0.082 : 0.072, (nRx || (isMale ? 0.068 : 0.056)) + 0.006));
  const rzCollar = rxCollar * 1.06;
  for (let s = 0; s < collarSegs; s++) {
    const a = (s / collarSegs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const px = neckCenterX + ca * rxCollar;
    const pz = neckCenterZ + sa * rzCollar;
    const py = crewNeckY(px, pz, isMale) + 0.001;
    collarPts.push(new THREE.Vector3(px, py, pz));
  }
  const collarCurve = new THREE.CatmullRomCurve3(collarPts, true);
  const collarGeo = new THREE.TubeGeometry(collarCurve, 64, 0.0085, 10, true);

  // Matte cotton jersey material with fine woven knit variation & subtle seam darkening.
  const uColor = new THREE.Color().copy(baseColor);
  const colorNodeBase = mx_noise_float(positionLocal.mul(vec3(260, 48, 260))).mul(0.055)
    .add(mx_noise_float(positionLocal.mul(vec3(42, 240, 42)).add(3.1)).mul(0.045));
  const foldAO = mx_noise_float(positionLocal.mul(vec3(18, 12, 18)).add(11.3)).mul(0.075);

  const shirtMat = new THREE.MeshStandardNodeMaterial();
  shirtMat.name = 'face-close-plain-shirt';
  const uShirtCol = uniform(uColor);
  shirtMat.colorNode = vec4(uShirtCol.mul(float(1.0).add(colorNodeBase).sub(foldAO)), 1.0);
  shirtMat.roughnessNode = float(0.90);
  shirtMat.metalnessNode = float(0.0);
  shirtMat.side = THREE.DoubleSide;

  const ribNode = mx_noise_float(positionLocal.mul(vec3(420, 42, 420))).mul(0.085);
  const collarMat = new THREE.MeshStandardNodeMaterial();
  collarMat.name = 'face-close-shirt-collar';
  collarMat.colorNode = vec4(uShirtCol.mul(float(0.90).add(ribNode)), 1.0);
  collarMat.roughnessNode = float(0.92);
  collarMat.metalnessNode = float(0.0);

  const group = new THREE.Group();
  group.name = 'face-close-shirt';
  const bodyMesh = new THREE.Mesh(shirtGeo, shirtMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.castShadow = true;
  collarMesh.receiveShadow = true;
  group.add(bodyMesh, collarMesh);

  const tris = Math.floor(outIdx.length / 3) + (collarGeo.index ? Math.floor(collarGeo.index.count / 3) : 0);

  return {
    group,
    triangles: tris,
    setColor(hex: THREE.ColorRepresentation) {
      uShirtCol.value.set(hex);
    },
    dispose() {
      shirtGeo.dispose();
      collarGeo.dispose();
      shirtMat.dispose();
      collarMat.dispose();
    },
  };
}
