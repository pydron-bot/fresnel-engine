// Static refinery outside the arena. The planetary backdrop is in orbit.ts.
import * as THREE from 'three/webgpu';
import { attribute, texture, uv } from 'three/tsl';
import { Rng } from '../sim/rng.ts';

interface BlinkerInst { pos: THREE.Vector3; r: number; g: number; b: number; size: number; phase: number; rate: number; }
interface PlumeInst { base: THREE.Vector3; t: number; life: number; size: number; }

function makeSpriteBatch(
  dot: THREE.Texture,
  cap: number,
  additive: boolean,
): { mesh: THREE.InstancedMesh; rgba: THREE.InstancedBufferAttribute } {
  const geo = new THREE.PlaneGeometry(1, 1);
  const rgba = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  geo.setAttribute('aColorAlpha', rgba);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
  const inst = attribute('aColorAlpha', 'vec4');
  const dotTex = texture(dot, uv());
  mat.colorNode = dotTex.rgb.mul(inst.rgb);
  mat.opacityNode = dotTex.a.mul(inst.a);
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.count = cap;
  mesh.frustumCulled = false;
  return { mesh, rgba };
}

export class Skyline {
  readonly group = new THREE.Group();
  private blinkers: BlinkerInst[] = [];
  private plumes: PlumeInst[] = [];
  private blinkerBatch: { mesh: THREE.InstancedMesh; rgba: THREE.InstancedBufferAttribute } | null = null;
  private plumeBatch: { mesh: THREE.InstancedMesh; rgba: THREE.InstancedBufferAttribute } | null = null;
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

  constructor(dot: THREE.Texture, radius: number, touch: boolean) {
    const rng = new Rng(31);
    const dark = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    const windowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.8, 0.32), fog: false });
    const parts: THREE.BufferGeometry[] = [];
    const lit: THREE.BufferGeometry[] = [];
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.rotateY(yaw);
      g.translate(x, y + h / 2, z);
      parts.push(g);
    };
    const cyl = (x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 10) => {
      const g = new THREE.CylinderGeometry(r1, r0, h, seg);
      g.translate(x, y + h / 2, z);
      parts.push(g);
    };
    const windows = (x: number, y: number, z: number, w: number, h: number, yaw: number, n: number) => {
      for (let i = 0; i < n; i++) {
        if (rng.next() < 0.45) continue;
        const g = new THREE.PlaneGeometry(rng.range(0.8, 2.2), 0.6);
        const ox = rng.range(-w / 2, w / 2);
        const oy = rng.range(0.15, 0.9) * h;
        g.translate(ox, oy, 0);
        g.rotateY(yaw);
        g.translate(x, y, z);
        lit.push(g);
      }
    };
    const blink = (pos: THREE.Vector3, color: number, size: number) => {
      if (touch) {
        lit.push(new THREE.OctahedronGeometry(size * 0.24).translate(pos.x, pos.y, pos.z));
        return;
      }
      const c = new THREE.Color(color);
      this.blinkers.push({ pos: pos.clone(), r: c.r, g: c.g, b: c.b, size, phase: rng.next() * 10, rate: rng.range(0.6, 1.1) });
    };

    // Lattice transfer towers behind the factory roofs. Every brace and service deck
    // joins the two existing skyline batches instead of becoming another draw.
    const up = new THREE.Vector3(0, 1, 0);
    const brace = (a: THREE.Vector3, b: THREE.Vector3, diameter: number) => {
      const axis = b.clone().sub(a);
      const geo = new THREE.BoxGeometry(diameter, axis.length(), diameter);
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
      geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      parts.push(geo);
    };
    const towers = touch ? 5 : 9;
    for (let i = 0; i < towers; i++) {
      const angle = (2 * Math.PI * (i + 0.34)) / towers;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const r = radius + 82;
      const height = 56 + ((i * 31) % 51);
      const x = c * r,
        z = s * r;
      const station = (side: number, y: number) => new THREE.Vector3(x - side * s, y, z + side * c);
      for (const sign of [-1, 1]) {
        brace(station(sign * 9, 0), station(sign * 4, height), 1.6);
        if (!touch)
          for (let j = 0; j < 7; j++) {
            brace(
              station(sign * (9 - (j * 5) / 7), (j * height) / 7),
              station(-sign * (9 - ((j + 1) * 5) / 7), ((j + 1) * height) / 7),
              0.48,
            );
          }
      }
      box(x, height - 10, z, 7, 8, 16, -angle);
      box(x, height, z, 8, 1.2, 25, -angle);
      box(x, height + 1, z, 1, 12, 1);
      lit.push(new THREE.BoxGeometry(7.2, 0.72, 16.2).rotateY(-angle).translate(x, height - 4, z));
      lit.push(new THREE.OctahedronGeometry(0.85).translate(x, height + 13, z));
    }

    const n = 34;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.06, 0.06);
      const r = radius + rng.range(10, 70);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const face = Math.atan2(-x, -z); // windows face the arena
      const kind = rng.next();
      if (kind < 0.25) {
        // Smoke stack(s).
        const h = rng.range(35, 70);
        cyl(x, 0, z, rng.range(2.2, 3.2), rng.range(1.4, 2), h);
        for (const ratio of [0.7, 0.87, 0.97]) {
          cyl(x, h * ratio, z, 2.7, 2.7, 1);
          lit.push(new THREE.CylinderGeometry(2.58, 2.58, 0.4, 12).translate(x, h * ratio - 0.31, z));
        }
        blink(new THREE.Vector3(x, h + 1, z), 0xff2a1a, 4);
        if (!touch && this.plumes.length < 15)
          this.plumes.push(...this.plumeAt(new THREE.Vector3(x, h, z), rng));
      } else if (kind < 0.45) {
        // Gantry crane: two legs, a long boom, a cab.
        const h = rng.range(26, 40);
        const yaw = a + Math.PI / 2;
        const ox = Math.cos(yaw) * 6;
        const oz = -Math.sin(yaw) * 6;
        box(x - ox, 0, z - oz, 1.2, h, 1.2);
        box(x + ox, 0, z + oz, 1.2, h, 1.2);
        box(x + Math.cos(a) * 10, h, z + Math.sin(a) * 10, 2, 1.6, 36, -a + Math.PI / 2);
        const tip = new THREE.Vector3(x + Math.cos(a) * 27, h, z + Math.sin(a) * 27);
        const mast = new THREE.Vector3(x, h + 12, z);
        brace(new THREE.Vector3(x, h, z), mast, 1.15);
        brace(mast, tip, 0.48);
        brace(tip, tip.clone().addScaledVector(up, -11), 0.28);
        box(tip.x, h - 13, tip.z, 2.2, 2, 2.2);
        box(x, h - 4, z, 4, 3.5, 4, face);
        windows(x + Math.sin(face) * 2.05, h - 4, z + Math.cos(face) * 2.05, 3, 3, face, 3);
        blink(new THREE.Vector3(x + Math.cos(a) * 27, h + 2, z + Math.sin(a) * 27), 0xff3020, 3);
      } else if (kind < 0.7) {
        // Tank farm.
        for (let k = 0; k < 3; k++) {
          const tx = x + rng.range(-12, 12);
          const tz = z + rng.range(-12, 12);
          cyl(tx, 0, tz, rng.range(5, 8), rng.range(5, 8), rng.range(8, 16), 16);
        }
      } else if (kind < 0.85) {
        // Processing block with lit windows.
        const w = rng.range(18, 34);
        const h = rng.range(14, 28);
        const d = rng.range(10, 18);
        box(x, 0, z, w, h, d, face);
        windows(x + Math.sin(face) * (d / 2 + 0.1), 0, z + Math.cos(face) * (d / 2 + 0.1), w, h, face, 14);
        blink(new THREE.Vector3(x, h + 0.5, z), 0xff3020, 2.5);
      } else {
        // Cooling tower: hyperbolic-ish.
        const h = rng.range(30, 45);
        cyl(x, 0, z, 13, 8, h * 0.6, 20);
        cyl(x, h * 0.6, z, 8, 9.5, h * 0.4, 20);
        cyl(x, h, z, 10.1, 10.1, 1.35, 20);
        lit.push(new THREE.CylinderGeometry(9.8, 9.8, 0.42, 20).translate(x, h - 0.25, z));
        if (!touch && this.plumes.length < 15)
          this.plumes.push(...this.plumeAt(new THREE.Vector3(x, h, z), rng, 3));
      }
    }
    // A low wall of junk between buildings so the horizon line is never bare.
    for (let i = 0; i < 70; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = radius + rng.range(0, 25);
      box(
        Math.cos(a) * r,
        0,
        Math.sin(a) * r,
        rng.range(6, 20),
        rng.range(4, 12),
        rng.range(6, 14),
        rng.next() * Math.PI,
      );
    }
    const merge = (gs: THREE.BufferGeometry[]) => {
      // Strip to position only so differently-built geometries merge.
      const out = new THREE.BufferGeometry();
      let n2 = 0;
      for (const g of gs) n2 += (g.index ? g.index.count : g.getAttribute('position').count) * 3;
      const arr = new Float32Array(n2);
      const colors = gs === parts ? new Float32Array(n2) : null;
      let o = 0;
      for (const g of gs) {
        const ng = g.index ? g.toNonIndexed() : g;
        const p = ng.getAttribute('position').array as Float32Array;
        arr.set(p, o);
        if (colors) {
          const normal = ng.getAttribute('normal');
          for (let j = 0; j < normal.count; j++) {
            const k = o + 3 * j;
            const sun = Math.max(0, -0.75 * normal.getX(j) + 0.35 * normal.getY(j) + 0.45 * normal.getZ(j));
            const air = THREE.MathUtils.clamp((Math.hypot(arr[k], arr[k + 2]) - radius) / 100, 0, 1);
            colors[k] = 0.018 + air * 0.074 + sun * 0.13;
            colors[k + 1] = 0.041 + air * 0.083 + sun * 0.061;
            colors[k + 2] = 0.076 + air * 0.094 + sun * 0.036;
          }
        }
        o += p.length;
        g.dispose();
      }
      out.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      if (colors) out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      out.computeBoundingSphere();
      return out;
    };
    const sil = new THREE.Mesh(merge(parts), dark);
    this.group.add(sil);
    if (lit.length) {
      const w = new THREE.Mesh(merge(lit), windowMat);
      (windowMat as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
      this.group.add(w);
    }
    if (this.blinkers.length) {
      this.blinkerBatch = makeSpriteBatch(dot, this.blinkers.length, true);
      this.group.add(this.blinkerBatch.mesh);
    }
    if (this.plumes.length) {
      this.plumeBatch = makeSpriteBatch(dot, this.plumes.length, false);
      this.group.add(this.plumeBatch.mesh);
    }
    this.update(0, 0, this.tmpQ);
  }

  private plumeAt(top: THREE.Vector3, rng: Rng, n = 5): PlumeInst[] {
    const out: PlumeInst[] = [];
    for (let i = 0; i < n; i++) {
      const life = rng.range(14, 22);
      out.push({ base: top.clone(), t: (i / n) * life, life, size: rng.range(14, 22) });
    }
    return out;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }

  update(dt: number, time: number, camQuat: THREE.Quaternion = this.tmpQ): void {
    if (this.blinkerBatch) {
      const arr = this.blinkerBatch.rgba.array as Float32Array;
      for (let i = 0; i < this.blinkers.length; i++) {
        const b = this.blinkers[i];
        const op = Math.sin(time * b.rate * 3 + b.phase) > 0.7 ? 1 : 0.08;
        this.tmpS.set(b.size, b.size, 1);
        this.tmpM.compose(b.pos, camQuat, this.tmpS);
        this.blinkerBatch.mesh.setMatrixAt(i, this.tmpM);
        const k = i * 4;
        arr[k] = b.r;
        arr[k + 1] = b.g;
        arr[k + 2] = b.b;
        arr[k + 3] = op;
      }
      this.blinkerBatch.mesh.instanceMatrix.needsUpdate = true;
      this.blinkerBatch.rgba.needsUpdate = true;
    }
    if (this.plumeBatch) {
      const arr = this.plumeBatch.rgba.array as Float32Array;
      for (let i = 0; i < this.plumes.length; i++) {
        const p = this.plumes[i];
        p.t = (p.t + dt) % p.life;
        const u = p.t / p.life;
        const sz = p.size * (0.5 + u * 1.6);
        this.tmpP.set(p.base.x + u * 40, p.base.y + u * 30, p.base.z + u * 8);
        this.tmpS.set(sz, sz, 1);
        this.tmpM.compose(this.tmpP, camQuat, this.tmpS);
        this.plumeBatch.mesh.setMatrixAt(i, this.tmpM);
        const k = i * 4;
        arr[k] = 0.16;
        arr[k + 1] = 0.11;
        arr[k + 2] = 0.085;
        arr[k + 3] = Math.min(1, u * 6) * (1 - u) * 0.35;
      }
      this.plumeBatch.mesh.instanceMatrix.needsUpdate = true;
      this.plumeBatch.rgba.needsUpdate = true;
    }
  }
}
