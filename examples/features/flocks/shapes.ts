/** The two hunters, built here: a falcon and a shark. A few hundred triangles each, with smooth normals. */
import * as THREE from 'three/webgpu';

/** A body of rings along z: [z, half width, half height, how high its middle is], nose first. */
function body(rings: readonly (readonly [number, number, number, number])[], round = 14): { p: number[]; i: number[] } {
  const p: number[] = [], i: number[] = [];
  rings.forEach(([z, w, h, y], r) => {
    for (let k = 0; k < round; k++) {
      const a = (k / round) * Math.PI * 2;
      p.push(Math.sin(a) * w, y + Math.cos(a) * h, z);
      if (r) { const m = (k + 1) % round, A = (r - 1) * round, B = r * round; i.push(A + k, B + k, A + m, A + m, B + k, B + m); }
    }
  });
  return { p, i };
}
/** A flat fin through its outline, thin at its edge: both sides of it. */
function fin(to: { p: number[]; i: number[] }, outline: readonly (readonly [number, number, number])[], thick: readonly [number, number, number]): void {
  const o = to.p.length / 3, n = outline.length, mid = [0, 1, 2].map((k) => outline.reduce((s, q) => s + q[k], 0) / n);
  for (const q of outline) to.p.push(...q);
  for (const s of [1, -1]) to.p.push(mid[0] + thick[0] * s, mid[1] + thick[1] * s, mid[2] + thick[2] * s);
  for (let k = 0; k < n; k++) { const m = (k + 1) % n; to.i.push(o + k, o + m, o + n, o + m, o + k, o + n + 1); }
}
function made({ p, i }: { p: number[]; i: number[] }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(i);
  g.computeVertexNormals();
  return g;
}

/** A shark 1 m long, its nose at z = 0.5. */
export function sharkGeometry(): THREE.BufferGeometry {
  const s = body([
    [0.5, 0.001, 0.001, 0.004], [0.485, 0.018, 0.012, 0.004], [0.45, 0.036, 0.026, 0.003], [0.39, 0.055, 0.046, 0.001], [0.3, 0.07, 0.066, 0], [0.19, 0.078, 0.08, 0], [0.06, 0.076, 0.082, 0], [-0.08, 0.062, 0.068, 0.002],
    [-0.2, 0.043, 0.048, 0.005], [-0.31, 0.025, 0.029, 0.009], [-0.385, 0.016, 0.017, 0.012], [-0.42, 0.011, 0.014, 0.013], [-0.43, 0.001, 0.001, 0.013],
  ], 18);
  fin(s, [[0, 0.07, 0.13], [0, 0.115, 0.085], [0, 0.17, 0.035], [0, 0.178, 0.018], [0, 0.13, 0.012], [0, 0.07, -0.01]], [0.007, 0, 0]);
  fin(s, [[0, 0.036, -0.225], [0, 0.066, -0.262], [0, 0.05, -0.262], [0, 0.03, -0.268]], [0.003, 0, 0]);
  fin(s, [[0, -0.035, -0.21], [0, -0.066, -0.255], [0, -0.045, -0.255], [0, -0.024, -0.262]], [0.003, 0, 0]);
  for (const x of [1, -1]) fin(s, [[x * 0.055, -0.028, 0.23], [x * 0.13, -0.055, 0.165], [x * 0.215, -0.088, 0.075], [x * 0.205, -0.086, 0.064], [x * 0.12, -0.056, 0.085], [x * 0.055, -0.034, 0.12]], [0, 0.006, 0]);
  fin(s, [[0, 0.02, -0.375], [0, 0.085, -0.45], [0, 0.17, -0.515], [0, 0.166, -0.53], [0, 0.07, -0.475], [0, 0.015, -0.44], [0, -0.04, -0.462], [0, -0.085, -0.482], [0, -0.075, -0.462], [0, 0, -0.395]], [0.005, 0, 0]);
  return made(s);
}

/** A falcon, 1 m from tip to tip with its wings half drawn in, as it stoops. */
export function falconGeometry(): THREE.BufferGeometry {
  const s = body([[0.24, 0.001, 0.001, -0.004], [0.225, 0.018, 0.018, 0], [0.19, 0.034, 0.036, 0.004], [0.12, 0.05, 0.05, 0], [0, 0.056, 0.052, 0], [-0.12, 0.036, 0.034, 0], [-0.2, 0.026, 0.014, 0], [-0.36, 0.032, 0.006, 0], [-0.38, 0.001, 0.001, 0]], 10);
  for (const x of [1, -1]) fin(s, [[x * 0.035, 0.018, 0.14], [x * 0.17, 0.035, 0.17], [x * 0.27, 0.03, 0.09], [x * 0.4, 0.008, -0.1], [x * 0.47, -0.004, -0.26], [x * 0.34, 0.008, -0.13], [x * 0.2, 0.02, -0.05], [x * 0.04, 0.012, -0.06]], [0, 0.008, 0]);
  return made(s);
}
