import * as T from 'three/webgpu';
import type { HumanoidBone } from '../../src/assets/humanoid/rig';
import type { Adult } from './cast';
import { Surface, smooth } from './mesh';

type Weight = [HumanoidBone, HumanoidBone, number];
export type Hold = 'Cup' | 'Wheel' | 'Rail';
const V = T.Vector3;
const radius = { Cup: 14, Wheel: 18, Rail: 21 };
const centre = new V(184, 730, 0);

// Millimetres in the bind pose. +X is the back of the left hand and
// +Z runs from little finger to index. Reflect only after building the frames.
export function addHand(
  g: Surface,
  weights: Weight[],
  sign: number,
  high: boolean,
  skin: number,
  id?: Adult,
  hold?: Hold,
) {
  const hand = sign === 1 ? 'handL' : 'handR';
  const arm = sign === 1 ? 'lowerArmL' : 'lowerArmR';
  const scale = id === 'sienna' ? 1.09 : id === 'petrol' ? 0.94 : id === 'cornflower' ? 1.04 : 1;
  const local = (p: T.Vector3) =>
    new V(sign * (201 + (p.x - 201) * scale), 815 + (p.y - 815) * scale, p.z * scale).multiplyScalar(0.001);
  const base = new T.Color(skin),
    pink = base.clone().lerp(new T.Color(0xf6987e), 0.12);
  const nail = base.clone().lerp(new T.Color(0xffd2bc), id === 'sienna' ? 0.17 : 0.27);

  function vertex(p: T.Vector3, color: T.Color, uv: [number, number], w = 1) {
    weights.push(w === 1 ? [hand, hand, 0] : [arm, hand, w]);
    return g.vertices.push({ p: local(p), color, uv }) - 1;
  }
  function tri(a: number, b: number, c: number) {
    if (sign === 1) g.indices.push(a, b, c);
    else g.indices.push(a, c, b);
  }
  // Share the first and last sector so the lighting travels around each joint.
  function tube(n: number, rows: number, sample: (j: number, a: number) => number, cap: () => number, finger = false) {
    let prev: number[] = [];
    for (let j = 0; j < rows; j++) {
      const row = Array.from({ length: n }, (_, i) => sample(j, (2 * Math.PI * (finger && !high ? i - 0.5 : i)) / n));
      if (j)
        for (let i = 0; i < n; i++) {
          const k = (i + 1) % n;
          tri(prev[i], prev[k], row[i]);
          tri(row[i], prev[k], row[k]);
        }
      prev = row;
    }
    const tip = cap();
    for (let i = 0; i < n; i++) tri(prev[i], prev[(i + 1) % n], tip);
  }
  // Wrist, heel, then the arch across the four metacarpal heads.
  const palm = [
    [855, 197, 15, 18],
    [813, 202, 20, 26],
    [784, 207, 20, 34],
    [752, 211, 16, 39],
    [739, 212, 12, 38],
    [731, 211, 6.5, 35],
  ];
  const rows = high ? palm : [palm[0], palm[1], palm[3], palm[5]];
  tube(
    high ? 32 : 8,
    rows.length,
    (j, a) => {
      const [h, x, r, d] = rows[j],
        back = Math.cos(a),
        width = Math.sin(a);
      const z = d * width;
      const low = smooth(790 - h, 0, 55);
      const arch = (width * width * 6 - Math.min(0, width) * 6) * low;
      const ridge = Math.pow(Math.cos(((z - 9.5) * Math.PI) / 19), 4) * low * Math.max(0, back);
      const p = new V(x + r * back + ridge * (id === 'petrol' ? 3 : 2) - width * width * low * 3, h + arch, z);
      const tone = base
        .clone()
        .lerp(pink, Math.max(0, -back))
        .multiplyScalar(0.98 + 0.12 * ridge - 0.08 * low * (1 - ridge));
      return vertex(p, tone, [(191 + z) / 256, (128 + (h - 701) * 0.82) / 256], 1 - smooth(h, 785, 849));
    },
    () => vertex(new V(212, 730, 0), base, [0.75, 0.59]),
  );

  // Shorter little finger and stepped root heights. The closed pose follows
  // the actual handle radius, with the pad inside and the nail outside.
  const fine = high ? [0, 0.13, 0.27, 0.35, 0.39, 0.43, 0.51, 0.6, 0.66, 0.7, 0.76, 0.83, 0.91, 0.955, 0.986] : [];
  for (let i = 0; i < 5; i++) {
    const thumb = i === 4;
    // Keep two extra thumb loops for opposition and a rounded pad. A
    // four-ring finger leaves six triangles for a separate, inset nail.
    const times = high ? fine : thumb ? [0, 0.24, 0.44, 0.61, 0.735, 0.944] : [0, 0.36, 0.66, 0.94];
    const len = [69, 86, 94, 88, 75][i],
      z = [-28, -10, 9, 28, 0][i];
    const r = [7.65, 8.8, 9.25, 9.1, 11.9][i];
    const root = [750, 743, 740, 743][i];
    const axis = hold ? radius[hold] + r : 0;
    const thumbPath = thumb
      ? new T.CatmullRomCurve3(
          (hold
            ? [
                [205, 795, 18],
                [183, 778, 33],
                [165, 757, 38],
                [166 - radius[hold], 737, 33],
                [161 - radius[hold], 725, 24],
                [166 - radius[hold], hold === 'Rail' ? 716 : 720, 9],
              ]
            : [
                [205, 795, 18],
                [197, 779, 34],
                [187, 761, 45],
                [180, 740, 48],
                [175, 720, 45],
              ]
          ).map((p) => new V(...p)),
        )
      : null;
    function path(t: number) {
      if (thumbPath) return thumbPath.getPoint(t);
      if (hold) {
        // The little finger rolls further under the rail at its first joint.
        const curl = i === 0 && hold === 'Rail' ? 0.19 * smooth(t, 0, 0.6) : 0;
        const a = -0.34 + (t * len) / axis + curl;
        const arc = hold === 'Wheel' ? (z * z) / 362 : 0;
        return new V(
          centre.x - arc + axis * Math.cos(a),
          centre.y - axis * Math.sin(a) + 7 * (1 - smooth(t, 0, 0.32)),
          z,
        );
      }
      const bend = t * (0.07 + 0.05 * (3 - i)) + 0.28 * Math.max(0, t - 0.38) + 0.24 * Math.max(0, t - 0.67);
      return new V(212 - len * bend, root - len * (t - 0.42 * bend * bend), z + (i - 1.5) * t * 1.6);
    }
    function frame(t: number) {
      const tangent = path(Math.min(1, t + 0.04))
        .sub(path(Math.max(0, t - 0.04)))
        .normalize();
      const out = new V(0, 0, 1).cross(tangent).normalize();
      if (thumb && hold) {
        // Across the first finger the thumb points down the handle. Orient
        // its nail away from the index pad, independently of the tip angle.
        out.set(-1, -0.27, 0.32);
        out.addScaledVector(tangent, -out.dot(tangent)).normalize();
      } else if (thumb) out.applyAxisAngle(tangent, 1.27);
      const side = tangent.clone().cross(out).normalize();
      const joint = Math.min(Math.abs(t - 0.38), Math.abs(t - 0.67));
      const width =
        r *
        (1.09 - 0.28 * t + 0.08 * Math.exp(-Math.pow(joint / 0.052, 2))) *
        Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.87) / 0.13, 2)));
      return { p: path(t), out, side, width, joint };
    }
    const rings = times.map(frame);
    const first = g.vertices.length;
    tube(
      high ? 14 : 5,
      times.length,
      (j, a) => {
        const { p, out, side, width, joint } = rings[j];
        const c = Math.cos(a),
          s = Math.sin(a);
        const pos = p
          .clone()
          .addScaledVector(out, width * c)
          .addScaledVector(side, width * s * 0.96);
        const shade = base
          .clone()
          .lerp(pink, 0.48 - 0.4 * c)
          .multiplyScalar(joint < 0.025 ? 0.88 : times[j] > 0.84 ? 1.07 : 1);
        return vertex(pos, shade, [0.16 + 0.05 * s, 0.81 + 0.12 * times[j]]);
      },
      () => vertex(path(1), pink, [0.16, 0.94]),
      true,
    );
    if (!high) {
      // Trace the flat dorsal facet itself, even around a bent knuckle.
      // The octagon leaves skin along the four sides and the whole end cap.
      const last = first + 5 * (times.length - 1);
      const a = g.vertices[last - 5].p,
        b = g.vertices[last - 4].p;
      const c = g.vertices[last].p,
        d = g.vertices[last + 1].p;
      // The thumb rolls as it closes. Flatten only its nail bed so the two
      // triangles underneath cannot poke through the centre of the nail.
      const middle = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);
      const normal = b.clone().sub(c).cross(d.clone().sub(a)).normalize().multiplyScalar(sign);
      for (const v of [a, b, c, d]) v.addScaledVector(normal, middle.clone().sub(v).dot(normal));
      normal.multiplyScalar(0.00012);
      const start = g.vertices.length;
      for (const [u, v] of [
        [0.3, 0],
        [0.7, 0],
        [1, 0.22],
        [1, 0.78],
        [0.7, 1],
        [0.3, 1],
        [0, 0.78],
        [0, 0.22],
      ]) {
        const x = 0.17 + u * 0.66;
        const y = thumb ? 0.06 + v * 0.53 : 0.36 + v * 0.46;
        const p = a.clone().lerp(b, x).lerp(c.clone().lerp(d, x), y).add(normal);
        weights.push([hand, hand, 0]);
        g.vertices.push({ p, color: nail, uv: [0.1 + 0.06 * u, 0.92 + 0.02 * v] });
      }
      for (let j = 1; j < 7; j++) tri(start, start + j, start + j + 1);
      continue;
    }
    g.grid(
      6,
      6,
      (u, v) => {
        const t = 0.747 + v * 0.109;
        const { p, out, side, width } = frame(t);
        const x = (2 * u - 1) * (0.23 + 0.18 * Math.sqrt(4 * v * (1 - v)));
        const lift = Math.sqrt(1 - x * x) + 0.022;
        weights.push([hand, hand, 0]);
        return {
          p: local(p.addScaledVector(out, width * lift).addScaledVector(side, width * x)),
          uv: [0.1 + u * 0.06, 0.92 + v * 0.02],
          color: nail.clone().multiplyScalar(v > 0.95 ? 1.1 : 1),
        };
      },
      sign === 1,
    );
  }
  return { centre: local(centre), scale };
}

// Build the things being held around their contact axis, local +Z.
// The demonstration attaches this pivot to the original wrist socket.
export function heldObject(hold: Hold, high: boolean) {
  const group = new T.Group();
  const n = high ? 32 : 8;
  function part(geometry: T.BufferGeometry, color: number) {
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.55, side: T.DoubleSide }));
    group.add(mesh);
    return mesh;
  }
  const r = radius[hold] * 0.001;
  if (hold === 'Rail') {
    part(new T.CylinderGeometry(r, r, 0.62, n), 0x117579).rotation.x = Math.PI / 2;
    for (const z of [-0.104, 0.104]) {
      const ring = part(new T.CylinderGeometry(0.024, 0.024, 0.015, n), 0xafc4c1);
      ring.position.z = z;
      ring.rotation.x = Math.PI / 2;
    }
  } else if (hold === 'Wheel') {
    const wheel = part(new T.TorusGeometry(0.181, r, high ? 24 : 5, high ? 80 : 16), 0x242326);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.x = -0.181;
    const spoke = part(new T.BoxGeometry(0.166, 0.022, 0.04), 0x6e777a);
    spoke.rotation.y = 0.64;
    spoke.position.set(-0.109, 0, -0.054);
    const hub = part(new T.CylinderGeometry(0.055, 0.055, 0.052, n), 0x242326);
    hub.position.x = -0.181;
  } else {
    // Tall enamel mug with an open top, rolled lip and loop handle.
    const enamel = 0x186568;
    const mug = part(
      new T.LatheGeometry(
        [
          [0, -67],
          [51, -67],
          [53, -62],
          [53, 67],
          [49, 67],
          [49, 62],
        ].map(([x, y]) => new T.Vector2(x * 0.001, y * 0.001)),
        high ? 48 : 12,
      ),
      enamel,
    );
    mug.rotation.x = Math.PI / 2;
    mug.position.x = -0.115;
    const drink = part(new T.CircleGeometry(0.049, high ? 48 : 12), 0x412219);
    drink.position.set(-0.115, 0, 0.062);
    const path = new T.CatmullRomCurve3(
      [
        [-0.071, 0, -0.056],
        [-0.012, 0, -0.054],
        [0, 0, -0.04],
        [0, 0, 0.04],
        [-0.012, 0, 0.054],
        [-0.071, 0, 0.056],
      ].map((p) => new V(...p)),
    );
    part(new T.TubeGeometry(path, high ? 42 : 10, r, high ? 18 : 5, false), enamel);
  }
  return group;
}
