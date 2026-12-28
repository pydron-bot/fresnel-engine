// The authoritative Collider gates drive an instanced blast shutter and its
// sacrificial ribs. Two draws for the entire field, static until a hit.
import * as THREE from 'three/webgpu';
import { SHUTTER_HP, type World } from '../sim/world.ts';

const ribs = 4;
const gauges = 5;
const platesPerGate = ribs * ribs;
const lightsPerGate = gauges + ribs * 2;

export class ShutterField {
  readonly group = new THREE.Group();
  private plates: THREE.InstancedMesh;
  private lights: THREE.InstancedMesh;
  private pose = new THREE.Object3D();
  private paint = new THREE.Color();
  private shown: number[];

  constructor(w: World) {
    const n = w.shutters.length;
    this.shown = Array(n).fill(-1);
    this.group.name = 'Blast shutters';
    this.plates = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({
        metalness: 0.56,
        roughness: 0.46,
      }),
      n * platesPerGate,
    );
    this.lights = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      n * lightsPerGate,
    );
    this.plates.receiveShadow = true;
    this.plates.name = 'Ceramic panels';
    this.lights.name = 'Breach indicators';
    for (const mesh of [this.plates, this.lights]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.update(w);
  }

  update(w: World) {
    let changed = false;
    let plates = false;
    let lights = false;
    for (let i = 0; i < w.shutters.length; i++) {
      const g = w.shutters[i];
      const t = g.closed ? 0 : Math.max(0, w.time - g.brokenAt);
      const state = g.closed ? g.hp : -2 - Math.min(1.25, t);
      if (t < 1.25) plates = true;
      if (g.closed) lights = true;
      if (state === this.shown[i]) continue;
      this.shown[i] = state;
      changed = true;
      const sx = g.max.x - g.min.x,
        sz = g.max.z - g.min.z;
      const height = g.max.y - g.min.y;
      const width = Math.max(sx, sz),
        depth = Math.min(sx, sz);
      const cx = (g.min.x + g.max.x) / 2,
        cz = (g.min.z + g.max.z) / 2;
      const yaw = sx < sz ? Math.PI / 2 : 0;
      const frac = g.hp / SHUTTER_HP;
      const place = (
        mesh: THREE.InstancedMesh,
        key: number,
        color: number,
        x: number,
        y: number,
        z: number,
        dx: number,
        dy: number,
        dz: number,
        tilt = 0,
        spin = 0,
      ) => {
        const p = this.pose;
        p.position.set(cx + (yaw ? z : x), g.min.y + y, cz + (yaw ? -x : z));
        p.rotation.set(spin, yaw, tilt, 'YXZ');
        if (!dy) p.position.y = -1000;
        p.scale.set(dx || 1, dy || 1, dz || 1);
        p.updateMatrix();
        mesh.setMatrixAt(key, p.matrix);
        mesh.setColorAt(key, this.paint.setHex(color));
      };
      for (let j = 0; j < platesPerGate; j++) {
        const row = Math.floor(j / ribs),
          col = j % ribs;
        const dx = (col + 0.5) / ribs - 0.5;
        const y = ((row + 0.5) / ribs) * height;
        const hot = frac < ((j * 7) % platesPerGate) / platesPerGate;
        const color = g.closed && hot ? 0x82381e : (row + col) % 2 ? 0x374058 : 0x4e576d;
        // Split the louvres outward, then let them fall under gravity. Never
        // leave solid-looking rubble where the sim has opened a driving lane.
        const lift = y + t * (1 + ((j * 7) % 5) - 10 * t);
        const scale = Math.max(0, Math.min(1, 1 - 0.55 * t + Math.min(lift, 0)));
        place(
          this.plates,
          i * platesPerGate + j,
          color,
          dx * (width + t * 10),
          lift,
          t * (col % 2 ? 1 : -1) * (2 + row),
          (width / ribs) * 0.985 * scale,
          (height / ribs) * 0.95 * scale,
          depth * scale,
          t * (col - 1.5) * 2,
          t * (row - 1.5) * 4,
        );
      }
      for (let j = 0; j < lightsPerGate; j++) {
        const id = i * lightsPerGate + j;
        if (j < gauges) {
          const lit = j < Math.ceil(gauges * frac);
          place(
            this.lights,
            id,
            lit ? 0xffd663 : 0x402418,
            width * 0.13 * (j - 2),
            height * 0.875,
            0,
            width * 0.11,
            g.closed ? height * 0.052 : 0,
            depth + 0.06,
          );
        } else {
          const sign = j % 2 ? 1 : -1;
          const offset = Math.floor((j - gauges) / 2);
          place(
            this.lights,
            id,
            frac < 0.5 ? 0xff5432 : 0xff9716,
            sign * width * (0.09 + offset * 0.105),
            height * 0.415,
            0,
            width * 0.045,
            g.closed ? height * 0.36 : 0,
            depth + 0.05,
            -sign * 0.32,
          );
        }
      }
    }
    if (changed) {
      this.plates.visible = plates;
      this.lights.visible = lights;
      for (const mesh of [this.plates, this.lights]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    }
  }
}

// Wayfinding on Rift Crossing. The letter and colour on either face of the
// gantry identify a lane even after the gate itself is gone. One static batch.
export function riftLanes(w: World) {
  const pieces: { matrix: THREE.Matrix4; color: number }[] = [];
  const pose = new THREE.Object3D();
  const strip = (color: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, yaw = 0) => {
    pose.position.set(x, y, z);
    pose.rotation.y = yaw;
    pose.scale.set(dx, dy, dz);
    pose.updateMatrix();
    pieces.push({ matrix: pose.matrix.clone(), color });
  };
  for (const gate of w.shutters) {
    const x = (gate.min.x + gate.max.x) / 2;
    const z = (gate.min.z + gate.max.z) / 2;
    const side = Math.sign(x);
    const lane = (w.map.relays ?? []).findIndex((point) => point.z === z);
    if (lane < 0) continue;
    const color = [0xffba45, 0x4fd5e8, 0xe997f7][lane];
    // Stencil-style A, B and C with contrasting wings on the crossbeam.
    for (const face of [-1, 1]) {
      const faceX = x + face * 2.04;
      const bar = (r: number, h: number, dx: number, dy: number) =>
        strip(0xfff3dc, faceX, 5.5 + h, z - face * r, 0.065, dy, dx);
      bar(-0.49, 0, 0.19, 1.5);
      if (lane !== 2) {
        bar(0, 0, 0.79, 0.17);
        bar(0.49, 0, 0.19, lane === 1 ? 1.27 : 1.5);
      }
      bar(0, 0.65, 0.79, 0.2);
      if (lane !== 0) bar(0, -0.65, 0.79, 0.2);
      for (const sign of [-1, 1]) {
        strip(color, faceX, 5.5, z + sign * 2.6, 0.06, 0.22, 3.15);
        strip(color, faceX, 5.5, z + sign * 4.5, 0.06, 1.15, 0.18);
      }
    }
    for (const sign of [-1, 1]) {
      // Keep the 4 m racing line clear for the Hammer. Chevrons point inward.
      for (let d = 4; d < (lane === 0 ? 61 : 31); d += 6) {
        strip(color, x + side * d, 0.014, z + sign * 2, 4, 0.025, 0.17);
        if (d < 21) strip(color, x + side * d, 0.014, z + sign * 0.65, 0.36, 0.025, 1.43, sign * side * 0.53);
      }
    }
  }
  const lanes = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), pieces.length);
  lanes.name = 'Rift lane signs';
  const paint = new THREE.Color();
  pieces.forEach(({ matrix, color }, i) => {
    lanes.setMatrixAt(i, matrix);
    lanes.setColorAt(i, paint.setHex(color));
  });
  return lanes;
}
