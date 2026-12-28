/**
 * The inside of a car at night. It is lit by four lamps at most (the strongest outside now: street lamps, cars coming the
 * other way), and only through the glass: for every pixel the way to each lamp is followed to the windows' planes, so
 * the pillars' shadows sweep over the dashboard, the wheel and the seats as a lamp goes by. No shadow map: 4 lamps x 4
 * windows of arithmetic. The instruments light what is near them.
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { cameraPosition, clamp, dot, float, Fn, max, mix, normalize, normalLocal, positionLocal, positionWorld, reflect, smoothstep, step, texture, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { HALF_MAX, uExposure } from './units';
import { MOON, night } from './nightLight';
import { fall } from './road';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const CABIN_LAMPS = 4;
export const cabinLamps = {
  /** Where they are, in the car's own metres (x right, y up, -z ahead); w their candela toward us. */
  at: uniformArray(Array.from({ length: CABIN_LAMPS }, () => new THREE.Vector4(0, 5, -20, 0)), 'vec4') as N,
  tint: uniformArray(Array.from({ length: CABIN_LAMPS }, () => new THREE.Vector4(1, 1, 1, 0)), 'vec4') as N,
  /** The instruments' brightness, cd/m2. */
  dash: uniform(5),
};
/** Soft inside of [a, b]. */
const between = (x: N, a: N, b: N, soft = 0.012): N => smoothstep(float(a).sub(soft), float(a).add(soft), x).mul(fall(float(b).sub(soft), float(b).add(soft), x));

/** Share of a lamp at `l` that reaches `p` through the glass. */
const throughGlass = Fn(([p, l]: [N, N]) => {
  const d = l.sub(p).toVar();
  const open = float(0).toVar();
  // Windscreen: a leaning plane from (y 0.93, z -1.12) to (y 1.38, z -0.42).
  const n = vec3(0, 0.841, -0.541), k = dot(vec3(0, 0.93, -1.12).sub(p), n).div(dot(d, n).add(1e-5)).toVar();
  const a = p.add(d.mul(k)).toVar();
  const up = a.y.sub(0.93).div(0.45).toVar();
  open.addAssign(step(0, k).mul(between(up, 0, 1, 0.02)).mul(between(a.x.abs(), -1, mix(0.70, 0.55, clamp(up, 0, 1)))));
  // Front and rear side windows, both sides.
  const ks = d.x.greaterThan(0).select(float(0.76), -0.76).sub(p.x).div(d.x.add(1e-5));
  const b = p.add(d.mul(ks)).toVar();
  open.addAssign(step(0, ks).mul(between(b.y, 0.95, 1.36)).mul(between(b.z, -0.72, 0.28).add(between(b.z, 0.42, 1.2))));
  // Rear window.
  const kr = float(1.75).sub(p.z).div(d.z.add(1e-5));
  const c = p.add(d.mul(kr)).toVar();
  open.addAssign(step(0, kr).mul(between(c.y, 1.0, 1.36)).mul(between(c.x.abs(), -1, 0.55)));
  return clamp(open, 0, 1);
});

function cabinLight(albedo: N, gloss: N, glow: N = null): N {
  return Fn(() => {
    const p = positionLocal.toVar(), n = normalize(normalLocal).toVar(), v = normalize(cameraPosition.sub(positionWorld)).toVar();
    const base = vec3(albedo).toVar(), sum = vec3(0).toVar(), seen = reflect(v.negate(), n).toVar();
    for (let i = 0; i < CABIN_LAMPS; i++) {
      const at = cabinLamps.at.element(i), tint = cabinLamps.tint.element(i);
      const d = at.xyz.sub(p).toVar(), r2 = dot(d, d).toVar(), l = d.div(r2.sqrt()).toVar();
      const lx = at.w.div(r2).mul(throughGlass(p, at.xyz)).toVar();
      const shine = max(dot(seen, l), 0).pow(24).mul(gloss).mul(1.6);
      // (A tenth of it comes back from the roof lining and the seats.)
      sum.addAssign(tint.xyz.mul(lx).mul(base.div(Math.PI).mul(max(dot(n, l), 0).add(0.1)).add(shine)));
    }
    // The instruments, a small bright patch over the column, and the middle screen.
    for (const [x, y, z, area, r, g, b] of [[-0.37, 0.93, -0.84, 0.016, 0.75, 0.95, 1.25], [0.06, 0.9, -0.82, 0.02, 0.7, 0.95, 1.4]] as const) {
      const d = vec3(x, y, z).sub(p).toVar(), r2 = max(dot(d, d), 0.02).toVar(), l = d.div(r2.sqrt());
      sum.addAssign(vec3(r, g, b).mul(cabinLamps.dash).mul(area).mul(max(l.z.negate(), 0)).div(r2).mul(base.div(Math.PI).mul(max(dot(n, l), 0)).add(max(dot(seen, l), 0).pow(16).mul(gloss).mul(0.5))));
    }
    // What the night sky leaves in here.
    sum.addAssign(base.div(Math.PI).mul(vec3(MOON).mul(night.moon.mul(0.06)).add(night.sky.mul(0.2))));
    if (glow) sum.addAssign(glow);
    return clamp(sum.mul(uExposure), 0, HALF_MAX);
  })();
}

const material = (albedo: N, gloss: number, glow: N = null) => {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.colorNode = cabinLight(albedo, float(gloss), glow) as never;
  return m;
};

/** The instruments, drawn: one dial pair and a middle screen. */
function instruments(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 320);
  const dial = (x: number, label: string, value: string, marks: number, needle: number) => {
    g.strokeStyle = '#9fc4e8'; g.lineWidth = 3; g.beginPath(); g.arc(x, 170, 118, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
    g.font = '500 17px sans-serif'; g.fillStyle = '#cfe4f7'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i <= marks; i++) {
      const a = Math.PI * (0.8 + (1.4 * i) / marks), co = Math.cos(a), si = Math.sin(a);
      g.lineWidth = i % 2 ? 2 : 5; g.beginPath(); g.moveTo(x + co * 104, 170 + si * 104); g.lineTo(x + co * 116, 170 + si * 116); g.stroke();
      if (i % 2 === 0) g.fillText(String(marks > 10 ? i * 10 : i), x + co * 84, 170 + si * 84);
    }
    const a = Math.PI * (0.8 + 1.4 * needle);
    g.strokeStyle = '#ff5a3c'; g.lineWidth = 6; g.beginPath(); g.moveTo(x + Math.cos(a) * 44, 170 + Math.sin(a) * 44); g.lineTo(x + Math.cos(a) * 102, 170 + Math.sin(a) * 102); g.stroke();
    g.fillStyle = '#eef6ff'; g.font = '600 44px sans-serif'; g.fillText(value, x, 168); g.font = '16px sans-serif'; g.fillStyle = '#8fb0cc'; g.fillText(label, x, 204);
  };
  dial(150, 'MPH', '70', 14, 0.5); dial(450, 'x1000 RPM', '2.1', 8, 0.26);
  g.fillStyle = '#7fd08a'; g.font = '20px sans-serif'; g.fillText('D', 300, 90); g.fillStyle = '#5c8cff'; g.fillRect(286, 235, 28, 14);
  g.fillStyle = '#10202c'; g.fillRect(640, 10, 384, 300);
  g.strokeStyle = '#2f6f9f'; g.lineWidth = 12; g.beginPath(); g.moveTo(700, 300); g.bezierCurveTo(760, 190, 850, 200, 930, 20); g.stroke();
  g.strokeStyle = '#1c3d50'; g.lineWidth = 5; g.beginPath(); g.moveTo(650, 120); g.lineTo(1000, 210); g.stroke();
  g.fillStyle = '#e8f3ff'; g.beginPath(); g.arc(800, 199, 10, 0, 7); g.fill();
  g.font = '600 26px sans-serif'; g.textAlign = 'left'; g.fillText('I-44 W', 662, 44); g.font = '20px sans-serif'; g.fillStyle = '#9ec3dd'; g.fillText('10:48 PM  41 F', 662, 74);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A mirror: looks up, in the one picture behind the car, the way its glass sends the eye. */
function mirrorMaterial(rear: THREE.Texture, rearView: N, lean: THREE.Vector3): THREE.NodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const n = uniform(lean) as N, d = reflect(normalize(positionWorld.sub(cameraPosition)), n).toVar();
    const clip = rearView.mul(vec4(d, 0)).toVar(), at = clip.xy.div(max(clip.w, 0.01)).mul(vec2(0.5, -0.5)).add(0.5);
    const e = max(uv().sub(0.5).abs().x, uv().sub(0.5).abs().y);
    return (texture(rear, clamp(at, 0.002, 0.998)) as N).rgb.mul(0.45).mul(fall(0.485, 0.5, e));
  })() as never;
  return m;
}

/** All of it, in the car's metres; the driver's eye is at (-0.37, 1.2, 0). */
export function buildCabin(rear: THREE.Texture, rearView: N): THREE.Group {
  const g = new THREE.Group(), layer = 1;
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    // (Turned here, so that every part's own metres are the car's.)
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const mesh = new THREE.Mesh(geo, m);
    mesh.layers.set(layer); mesh.frustumCulled = false;
    g.add(mesh);
    return mesh;
  };
  const grain = positionLocal.mul(420).sin();
  const plastic = material(vec3(0.045).add(grain.x.mul(grain.y).mul(grain.z).mul(0.006)), 0.035), leather = material(vec3(0.05, 0.045, 0.042), 0.09), lining = material(vec3(0.13, 0.125, 0.118), 0), trim = material(vec3(0.08), 0.3), skin = material(vec3(0.42, 0.26, 0.19), 0.03), cloth = material(vec3(0.05, 0.065, 0.1), 0);
  // Dashboard: a drawn section pulled across the car, with a hood over the instruments.
  const s = new THREE.Shape();
  s.moveTo(1.16, 0.6); s.lineTo(1.16, 0.93); s.bezierCurveTo(1.05, 0.975, 0.92, 0.985, 0.86, 0.965); s.bezierCurveTo(0.8, 0.945, 0.79, 0.9, 0.795, 0.86); s.lineTo(0.76, 0.78); s.lineTo(0.72, 0.74); s.lineTo(0.74, 0.6); s.lineTo(1.16, 0.6);
  put(new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -0.75).rotateY(Math.PI / 2), plastic);
  const hood = new THREE.Shape();
  hood.moveTo(-0.21, 0); hood.bezierCurveTo(-0.2, 0.085, -0.1, 0.1, 0, 0.1); hood.bezierCurveTo(0.1, 0.1, 0.2, 0.085, 0.21, 0); hood.lineTo(0.195, 0); hood.bezierCurveTo(0.185, 0.07, 0.1, 0.086, 0, 0.086); hood.bezierCurveTo(-0.1, 0.086, -0.185, 0.07, -0.195, 0); hood.lineTo(-0.21, 0);
  put(new THREE.ExtrudeGeometry(hood, { depth: 0.16, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 12 }), plastic, -0.37, 0.925, -0.95);
  const shown = texture(instruments()) as N;
  const screen = (w: number, h: number, u0: number, u1: number, level: number, x: number, y: number, z: number, lean: number) => {
    const geo = new THREE.PlaneGeometry(w, h), at = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) at.setX(i, u0 + (u1 - u0) * at.getX(i));
    const m = new THREE.MeshBasicNodeMaterial();
    m.colorNode = (shown.rgb as N).mul(cabinLamps.dash).mul(level).mul(uExposure).add(0.0004) as never;
    put(geo, m, x, y, z, lean);
  };
  screen(0.36, 0.17, 0, 0.6, 1.6, -0.37, 0.925, -0.835, -0.25);
  put(new RoundedBoxGeometry(0.31, 0.2, 0.02, 3, 0.012), trim, 0.06, 0.93, -0.805, -0.16);
  screen(0.285, 0.18, 0.625, 1, 0.8, 0.06, 0.931, -0.793, -0.16);
  for (const x of [-0.66, 0.34, 0.62]) put(new RoundedBoxGeometry(0.13, 0.06, 0.02, 2, 0.01), trim, x, 0.88, -0.79, -0.1);
  // Wheel, column, hands and sleeves.
  const wheelLean = -0.42, wheel = new THREE.Vector3(-0.37, 0.905, -0.5);
  put(new THREE.TorusGeometry(0.183, 0.0155, 14, 56), leather, wheel.x, wheel.y, wheel.z, wheelLean);
  put(new RoundedBoxGeometry(0.15, 0.1, 0.05, 4, 0.02), plastic, wheel.x, wheel.y, wheel.z - 0.015, wheelLean);
  for (const a of [0.05, Math.PI - 0.05, -Math.PI / 2]) put(new RoundedBoxGeometry(0.12, 0.03, 0.018, 2, 0.007).translate(0.11, 0, 0).rotateZ(a), trim, wheel.x, wheel.y, wheel.z - 0.01, wheelLean);
  for (const side of [-1, 1]) {
    const a = side < 0 ? Math.PI * 0.9 : Math.PI * 0.1, local = new THREE.Vector3(Math.cos(a) * 0.183, Math.sin(a) * 0.183, 0).applyEuler(new THREE.Euler(wheelLean, 0, 0)).add(wheel);
    for (let f = 0; f < 4; f++) put(new THREE.CapsuleGeometry(0.0095, 0.05, 5, 10), skin, local.x + side * 0.004, local.y - 0.028 + f * 0.02, local.z - 0.018, 0.3, 0, Math.PI / 2 + side * 0.15);
    put(new THREE.SphereGeometry(0.034, 18, 12).scale(0.85, 1.25, 0.75), skin, local.x + side * 0.026, local.y - 0.004, local.z + 0.018);
    put(new THREE.CapsuleGeometry(0.0115, 0.036, 5, 10), skin, local.x - side * 0.004, local.y + 0.036, local.z + 0.018, 0.2, 0, side * 0.7);
    put(new THREE.CapsuleGeometry(0.037, 0.3, 6, 16), cloth, local.x + side * 0.07, local.y - 0.13, local.z + 0.15, 0.85, 0, side * 0.45);
  }
  // Pillars, roof, doors, seats.
  const bar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, d: number, m: THREE.Material) => {
    const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), way = b.clone().sub(a), geo = new RoundedBoxGeometry(w, way.length(), d, 3, Math.min(w, d) * 0.4);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
    const mid = a.add(b).multiplyScalar(0.5);
    put(geo, m, mid.x, mid.y, mid.z);
  };
  for (const x of [-1, 1]) {
    bar(x * 0.76, 0.9, -1.16, x * 0.6, 1.4, -0.4, 0.055, 0.085, lining);
    bar(x * 0.78, 0.6, 0.35, x * 0.66, 1.4, 0.35, 0.05, 0.1, lining);
    put(new RoundedBoxGeometry(0.06, 0.42, 1.6, 3, 0.025), plastic, x * 0.8, 0.735, -0.3);
  }
  put(new THREE.BoxGeometry(1.25, 0.03, 2), lining, 0, 1.415, 0.6);
  put(new RoundedBoxGeometry(1.2, 0.05, 0.07, 3, 0.02), lining, 0, 1.4, -0.41);
  // Bonnet, seen over the dashboard: outside, but the cabin's own.
  const bonnet = new THREE.PlaneGeometry(1.5, 1.25, 20, 14).rotateX(-Math.PI / 2), bp = bonnet.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i); bp.setY(i, 0.055 * (z / 1.25) - 0.09 * (x / 0.75) ** 4 - 0.07 * Math.max(0, -z) ** 2 + 0.012 * Math.exp(-(((Math.abs(x) - 0.5) / 0.06) ** 2))); }
  bonnet.computeVertexNormals();
  put(bonnet, material(vec3(0.02, 0.03, 0.05), 0.12), 0, 0.88, -1.78);
  // Mirrors: glass in a dark shell. Each leans so that the driver sees straight back in it.
  const back = (x: number, y: number, z: number, tx: number, ty: number) => {
    const at = new THREE.Vector3(x, y, z), toEye = new THREE.Vector3(-0.37, 1.2, 0).sub(at).normalize(), out = new THREE.Vector3(tx, ty, 10).sub(at).normalize();
    return toEye.add(out).normalize();
  };
  const mirror = (w: number, h: number, x: number, y: number, z: number, n: THREE.Vector3, r: number) => {
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(n, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))), e = new THREE.Euler().setFromQuaternion(q);
    put(new RoundedBoxGeometry(w + 0.022, h + 0.02, 0.03, 4, r), plastic, x - n.x * 0.018, y - n.y * 0.018, z - n.z * 0.018, e.x, e.y, e.z);
    put(new THREE.PlaneGeometry(w, h), mirrorMaterial(rear, rearView, n), x, y, z, e.x, e.y, e.z);
  };
  mirror(0.235, 0.062, 0, 1.335, -0.52, back(0, 1.335, -0.52, 0, 0.95), 0.013);
  mirror(0.17, 0.11, -0.93, 0.99, -0.7, back(-0.93, 0.99, -0.7, -3.1, 0.55), 0.015);
  mirror(0.17, 0.11, 0.93, 0.99, -0.7, back(0.93, 0.99, -0.7, 3.1, 0.55), 0.015);
  return g;
}
