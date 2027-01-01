import * as T from 'three/webgpu';
import { smooth, type Surface } from './mesh';

// Offsets in mm, scales about the eye line. Keep each difference local:
// changing the jaw should not also move the temples or the shoulders.
export const people = {
  sienna: {
    width: 1.093, jaw: 0.098, chin: 0.04, eye: -0.22, brow: 3.5, cheek: 4,
    bridge: -6, nose: 0.45, neck: 1.28, shoulders: 1.29, headSize: 1.09,
    depth: 1.36, height: 1.001, hips: 1.185,
    skin: 0x814b32, hair: 0x261f1d, brows: 0x37251d,
    iris: ['#48291b', '#362218', '#241616'],
  },
  petrol: {
    width: 1.074, jaw: 0.052, chin: -0.036, eye: -0.25, brow: -2, cheek: 5,
    bridge: -5, nose: 0.14, neck: 1.09, shoulders: 1.05, headSize: 1.035,
    depth: 1.2, height: 0.919, hips: 1.095,
    skin: 0xd29775, hair: 0xb6aea0, brows: 0x5c4737,
    iris: ['#613d29', '#422319', '#261910'],
  },
  cornflower: {
    width: 0.992, jaw: -0.032, chin: 0.058, eye: -0.151, brow: 4, cheek: 3,
    bridge: 6, nose: 0.015, neck: 1.01, shoulders: 1.057, headSize: 1.055,
    depth: 1.034, height: 1.086, hips: 1.003,
    skin: 0xb4734d, hair: 0x281d17, brows: 0x2f1e18,
    iris: ['#634029', '#452719', '#211310'],
  },
  brick: {
    width: 1.09,
    jaw: 0.13,
    chin: 0.08,
    eye: -0.12,
    brow: 4,
    cheek: -1,
    bridge: -6,
    nose: 0.3,
    neck: 1.24,
    shoulders: 1.115,
    headSize: 1.085,
    depth: 1.22,
    height: 1.057,
    hips: 1.04,
    skin: 0x8c5339,
    hair: 0x231b19,
    brows: 0x483021,
    iris: ['#623720', '#442716', '#321e16'],
  },
  sage: {
    width: 0.94,
    jaw: 0.015,
    chin: 0.066,
    eye: -0.14,
    brow: 1,
    cheek: -5,
    bridge: 5,
    nose: -0.09,
    neck: 0.95,
    shoulders: 0.91,
    headSize: 1.055,
    depth: 1.08,
    height: 0.928,
    hips: 1.07,
    skin: 0xca916e,
    hair: 0xb6b2a9,
    brows: 0x867568,
    iris: ['#978778', '#607682', '#4c5662'],
  },
  indigo: {
    width: 1.045,
    jaw: -0.03,
    chin: -0.075,
    eye: -0.2,
    brow: -2,
    cheek: 4,
    bridge: -9,
    nose: 0.025,
    neck: 1.02,
    shoulders: 0.975,
    headSize: 1.115,
    depth: 0.99,
    height: 1.074,
    hips: 0.99,
    skin: 0xc68d65,
    hair: 0x201d22,
    brows: 0x423531,
    iris: ['#614132', '#3d261d', '#231920'],
  },
};
export type Adult = keyof typeof people;
const bell = (s: number) => Math.exp(-s * s);
export function fitPoint(point: T.Vector3, id: Adult) {
  const a = people[id];
  const x = point.x * 1000,
    y = point.y * 1000,
    z = point.z * 1000;
  const front = smooth(z, 20, 85);
  const nose = front * bell((y + 39) / 19) * bell(x / 21);
  const orbit = front * bell((Math.abs(x) - 32) / 21);
  const under = smooth(-y, 30, 106);
  point.x *= a.width + a.jaw * under + a.nose * nose;
  if (id === 'brick') {
    // Keep the temple inset but carry the width up over the ears.
    // The dome drops 20 mm at its peak relative to the second fit.
    point.x *= 1 - 0.05 * smooth(y, 0, 43) + 0.102 * smooth(y, 27, 104);
    point.y -= 0.008 * smooth(y, 22, 119);
  }
  // Work around the eye line, so the eyelid, iris and brow rigs stay
  // registered with the animated face under the same deformation.
  if (id === 'sienna') {
    point.x *= 1 + 0.046 * bell((y + 46) / 28);
    point.z += 0.009 * under * front + 0.004 * bell((y + 60) / 13) * front;
    point.y -= 0.011 * smooth(y, 26, 120);
  } else if (id === 'petrol') {
    const fullness = bell((y + 47) / 39);
    point.x *= 1 + 0.06 * fullness;
    point.z += front * (0.007 * fullness - 0.004 * orbit * bell(y / 16));
    point.y += 0.003 * bell((Math.abs(x) - 31) / 10) * bell((y + 73) / 9) * front;
  } else if (id === 'cornflower') {
    point.z += front * (0.007 * bell((y + 17) / 22) * bell(x / 12) -
      0.005 * bell((y + 52) / 13) * orbit);
    point.x *= 1 + 0.048 * bell((y + 23) / 20) - 0.05 * bell((y + 59) / 20);
  }
  point.y *= 1 + a.chin * smooth(-y, 0, 81) + a.eye * orbit * bell(y / 13);
  point.z +=
    0.001 *
    (a.bridge * nose +
      a.brow * orbit * bell((y - 22) / 15) +
      a.cheek * orbit * bell((y + 28) / 21) +
      (id === 'brick' ? 6 * under * front : 0));
  return point;
}

export function fitPiece(piece: ReturnType<Surface['build']>, id: Adult, street: boolean) {
  const a = people[id],
    { mesh, vertices } = piece;
  const neck = mesh.name === 'Neck',
    top = mesh.name === 'Pine jersey';
  const geo = mesh.geometry;
  for (const [i, v] of vertices.entries()) {
    if (neck || top) {
      if (neck) {
        const angle = Math.atan2(v.p.x, v.p.z - 18 / 3200);
        const u = 0.5 + angle / (2 * Math.PI);
        geo.attributes.uv.setXY(i, (760 + 760 * u) / 1536, 1 - Math.min(1008, 790 - 980 * v.p.y) / 1024);
      }
      const collar = 1 - smooth(-v.p.y, 0.13, 0.29);
      if (top && id === 'petrol') {
        const waist = bell((v.p.y + 0.456) / 0.159) * (1 - (v.arm ?? 0));
        v.p.x *= 1 + waist * 0.18;
        v.p.z += 0.021 * waist * smooth(v.p.z, 0, 0.09);
      }
      if (top && (id === 'sienna' || id === 'cornflower')) {
        const drape = bell((v.p.y + 0.466) / 0.19) * (1 - (v.arm ?? 0));
        v.p.x *= 1 + drape * (id === 'sienna' ? 0.28 : 0.115);
        v.p.z *= 1 + drape * 0.15;
      }
      // During walks the skeleton group supplies the shoulder scale.
      const w = street ? 1 : a.shoulders,
        d = street ? 1 : a.depth;
      v.p.x *= w + (a.neck / (street ? a.shoulders : 1) - w) * collar;
      v.p.z *= d + (a.neck / (street ? a.depth : 1) - d) * collar;
    } else {
      // Transfer each deformation at its endpoint. For a smiling blink
      // F(rest + smile + blink + seal) must close on the same edge.
      if (mesh.name === 'Chestnut waves') {
        const tips = smooth(-v.p.y, 0.015, 0.144);
        if (id === 'sage') v.p.y += 0.032 * tips;
        if (id === 'indigo') {
          v.p.y -= 0.043 * tips;
          v.p.x *= 1 - 0.08 * tips;
        }
      }
      const rest = v.p.clone(),
        result = fitPoint(v.p, id);
      const combined = v.seal && fitPoint(rest.clone().add(v.smile!).add(v.blink!).add(v.seal), id);
      for (const delta of [v.smile, v.blink]) if (delta) fitPoint(delta.add(rest), id).sub(result);
      if (combined) v.seal!.copy(combined).sub(result).sub(v.smile!).sub(v.blink!);
      // Keep the eye anchor fixed as the facial features and their
      // expression displacements grow together in the clothed study.
      if (street) {
        for (const d of [result, v.blink, v.smile, v.seal]) d?.multiplyScalar(a.headSize);
      }
    }
    geo.attributes.position.setXYZ(i, v.p.x, v.p.y, v.p.z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return piece;
}
