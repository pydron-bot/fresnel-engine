/** The parts of the face that are not fur: eyes with lids, the nose, the mouth and the whiskers. */
import * as THREE from 'three/webgpu';
import { atan, cameraPosition, dot, float, length, max, mix, modelWorldMatrixInverse, mx_noise_float, normalize, normalView, positionGeometry, positionViewDirection, pow, reflect, sin, smoothstep, sqrt, uniform, vec3, vec4 } from 'three/tsl';
import { atHead, EYE, NOSE } from './fox';
import { gridLine, SmoothShape, surfaceOf } from './smooth';

export interface Face {
  /** Hang this on the head bone; its origin is the one of the model at rest. */
  readonly root: THREE.Group;
  /** The colour of the fur on the lids. */
  readonly tint: THREE.Color;
  /** 0 open, 1 closed. */
  lids(left: number, right: number): void;
  /** Where the eyes look, in the head's space. */
  look(to: THREE.Vector3): void;
}

/** The iris, seen through the bulge of the eye, a tall pupil, a dark ring, and light on the wet surface. */
function eyeMaterial(gaze: THREE.UniformNode<'vec3', THREE.Vector3>): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial(), n = normalize(positionGeometry), from = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz, v = normalize(from.sub(positionGeometry.mul(EYE.r)));
  const g = normalize(gaze), eta = float(1 / 1.34), c = max(dot(n, v), 0), bent = v.negate().mul(eta).add(n.mul(eta.mul(c).sub(sqrt(float(1).sub(eta.mul(eta).mul(float(1).sub(c.mul(c)))))))).toVar();
  // Where the bent ray meets the flat iris inside.
  const reach = float(0.66).sub(dot(n, g)).div(dot(bent, g).min(-0.05)), q = n.add(bent.mul(max(reach, 0))).sub(g.mul(0.66)), side = normalize(vec3(g.z, 0, g.x.negate())), up = normalize(vec3(g.y.mul(g.x).negate(), float(1), g.y.mul(g.z).negate())), x = dot(q, side), y = dot(q, up), r = length(vec3(x, y, 0)), a = atan(y, x);
  const fibre = mx_noise_float(vec3(sin(a).mul(9), a.cos().mul(9), r.mul(4))).mul(0.5).add(0.5), fine = mx_noise_float(vec3(sin(a).mul(26), a.cos().mul(26), r.mul(2))).mul(0.5).add(0.5);
  const amber = mix(vec3(0.95, 0.5, 0.08), vec3(0.42, 0.13, 0.015), smoothstep(0.26, 0.66, r)).mul(mix(0.62, 1.3, fibre.mul(0.6).add(fine.mul(0.4))));
  const pupil = smoothstep(0.93, 1.05, length(vec3(x.div(0.285), y.div(0.4), 0))), ring = smoothstep(0.74, 0.58, r), white = mix(vec3(0.03, 0.018, 0.012), vec3(0.1, 0.06, 0.045), smoothstep(0.7, 1, r));
  const iris = mix(white, amber.mul(ring.mul(0.92).add(0.08)), smoothstep(0.76, 0.68, r)).mul(pupil.mul(0.985).add(0.015));
  // Light that gathers on the side away from its source; shade under the upper lid.
  const lit = smoothstep(0.75, -0.55, n.y.add(n.x.mul(0.25))).mul(0.75).add(0.42), shade = smoothstep(0.95, 0.35, n.y);
  // What the wet surface mirrors: the bright sky above, a window of light, the wood below.
  const w = reflect(positionViewDirection.negate(), normalView), f = pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 4).mul(0.55).add(0.035);
  const sky = mix(vec3(0.05, 0.06, 0.03), vec3(1.1, 1.05, 1.0), smoothstep(-0.1, 0.75, w.y)), big = smoothstep(0.93, 0.965, dot(w, normalize(vec3(-0.42, 0.62, 0.66)))), tiny = smoothstep(0.985, 0.993, dot(w, normalize(vec3(0.5, -0.28, 0.82))));
  m.colorNode = iris.mul(lit).mul(shade).mul(1.35).add(sky.mul(f)).add(vec3(1, 0.97, 0.92).mul(big.mul(2.4).add(tiny.mul(0.45))));
  return m;
}

export function makeFace(on: (x: number, y: number, z: number, above?: number) => THREE.Vector3, small: boolean): Face {
  const root = new THREE.Group(), gaze = uniform(new THREE.Vector3(0, 0, 1)), lids: { upper: THREE.Mesh; lower: THREE.Mesh }[] = [];
  const ball = new THREE.SphereGeometry(1, small ? 24 : 40, small ? 16 : 28), eye = eyeMaterial(gaze);
  // Lids are caps a little larger than the eye that turn about its corners.
  const cap = new THREE.SphereGeometry(EYE.r * 1.05, small ? 20 : 32, small ? 8 : 12, 0, Math.PI, 0, Math.PI).rotateX(-Math.PI / 2), skin = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, side: THREE.DoubleSide }), edge = smoothstep(0.0015, 0.0005, positionGeometry.y), tint = uniform(new THREE.Color(0xe8893a)), fuzz = mx_noise_float(positionGeometry.mul(vec3(2600, 700, 700))).mul(0.3).add(0.6);
  skin.colorNode = mix(mix((tint as unknown as THREE.Node<'vec3'>).add(vec3(0.12, 0.09, 0.07)).mul(fuzz), vec3(0.05, 0.026, 0.016), max(smoothstep(0.0034, 0.0014, positionGeometry.y).mul(0.7), smoothstep(0.55, 1, positionGeometry.y.div(EYE.r)).mul(0.6))), vec3(0.006, 0.005, 0.005), edge);
  skin.roughnessNode = mix(0.8, 0.22, edge);
  for (const s of [1, -1]) {
    const at = new THREE.Group();
    at.position.set(s * EYE.x, EYE.y, EYE.z);
    // The outer corner is higher, and the eye looks a little to its side.
    at.rotation.set(0, s * 0.34, s * 0.12, 'YXZ');
    const b = new THREE.Mesh(ball, eye);
    b.scale.setScalar(EYE.r);
    b.position.copy(at.position);
    root.add(b);
    const upper = new THREE.Mesh(cap, skin), lower = new THREE.Mesh(cap, skin);
    at.add(upper, lower);
    root.add(at);
    lids.push({ upper, lower });
  }

  // The nose: an egg with two holes, and a fold down the middle.
  const [nx, ny, nz] = NOSE, nose = new SmoothShape([
    { name: 'n', a: [nx, ny, nz - 0.002], radii: [0.0108, 0.0078, 0.0085], melt: 0.004 }, { name: 'l', a: [0.0055, ny - 0.0012, nz + 0.0005], radii: [0.0056, 0.0056, 0.0066], melt: 0.004 }, { name: 'r', a: [-0.0055, ny - 0.0012, nz + 0.0005], radii: [0.0056, 0.0056, 0.0066], melt: 0.004 },
    { name: 'hl', a: [0.0048, ny - 0.0018, nz + 0.0064], b: [0.0098, ny - 0.0004, nz + 0.001], ra: 0.0021, rb: 0.0014, melt: 0.0018, carve: true }, { name: 'hr', a: [-0.0048, ny - 0.0018, nz + 0.0064], b: [-0.0098, ny - 0.0004, nz + 0.001], ra: 0.0021, rb: 0.0014, melt: 0.0018, carve: true },
    { name: 'fold', a: [0, ny - 0.001, nz + 0.0082], b: [0, ny - 0.009, nz + 0.0045], ra: 0.0009, rb: 0.0011, melt: 0.0015, carve: true },
  ]);
  const line = (c: number): Float32Array => gridLine(c - 0.0145, c + 0.0145, () => (small ? 0.0019 : 0.00115)), s = surfaceOf(nose, line(nx), line(ny), line(nz)), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3));
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  const wet = new THREE.MeshStandardNodeMaterial({ color: 0x0d0a0a, roughness: 0.34 }), grain = mx_noise_float(positionGeometry.mul(1500));
  wet.roughnessNode = grain.mul(0.12).add(0.36);
  wet.colorNode = vec3(0.012, 0.009, 0.009).mul(grain.mul(0.4).add(1)).add(vec3(0.05, 0.055, 0.065).mul(pow(float(1).sub(max(dot(normalView, positionViewDirection), 0)), 3)));
  root.add(new THREE.Mesh(g, wet));

  // The mouth: down from the nose, then back along both sides with a slight curve up. It lies in the short fur.
  const lip = new THREE.MeshStandardNodeMaterial({ color: 0x120b0a, roughness: 0.55 }), way = new THREE.Vector3();
  const line2 = (points: [number, number, number][], r: number, lift: number): void => {
    const through = points.map(([x, y, z]) => { const p = on(...atHead(x, y, z)); return p.addScaledVector(way.copy(p).sub(on(...atHead(x, y, z), 0.004)).normalize(), -lift); });
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(through), small ? 14 : 28, r, 5), lip));
  };
  line2([[0, 0.4405, 0.2], [0, 0.437, 0.198], [0, 0.4335, 0.195]], 0.0009, 0.0026);
  for (const k of [1, -1]) line2([[0, 0.4335, 0.196], [k * 0.004, 0.432, 0.192], [k * 0.009, 0.4322, 0.185], [k * 0.0145, 0.4345, 0.175], [k * 0.0195, 0.438, 0.163], [k * 0.024, 0.4425, 0.15]], 0.001, 0.003);

  // Whiskers.
  const hairs: number[] = [], index: number[] = [];
  for (const k of [1, -1]) for (let i = 0; i < 9; i++) {
    const row = i % 3, col = Math.floor(i / 3), from = on(...atHead(k * 0.02, 0.4425 + row * 0.0045, 0.176 - col * 0.007 - row * 0.002)), long = 0.045 + 0.014 * ((i * 7) % 5) / 5 + col * 0.01, way = new THREE.Vector3(k * (0.92 - row * 0.05), 0.12 * (row - 1) + 0.05, 0.22 - col * 0.16).normalize(), base = hairs.length / 3;
    for (let j = 0; j <= 7; j++) {
      const t = j / 7, p = from.clone().addScaledVector(way, long * t).add(new THREE.Vector3(0, -0.014 * t * t, -0.012 * t * t)), w = 0.00026 * (1 - t * 0.85);
      hairs.push(p.x, p.y - w, p.z, p.x, p.y + w, p.z);
      if (j) index.push(base + j * 2 - 2, base + j * 2 - 1, base + j * 2, base + j * 2 - 1, base + j * 2 + 1, base + j * 2);
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(hairs, 3));
  wg.setIndex(index);
  const whisker = new THREE.MeshBasicNodeMaterial({ color: 0x9a8f86, side: THREE.DoubleSide });
  root.add(new THREE.Mesh(wg, whisker));

  const face: Face = {
    root, tint: tint.value,
    lids(left, right) {
      for (let i = 0; i < 2; i++) {
        // Open they show an almond, closed they meet a little below the middle.
        const shut = i ? right : left;
        lids[i].upper.rotation.x = -0.82 + 1.27 * shut;
        lids[i].lower.rotation.x = Math.PI + 0.5 - 0.05 * shut;
      }
    },
    look(to) { gaze.value.copy(to).normalize(); },
  };
  face.lids(0, 0);
  return face;
}
