// Nightfall's visible capture boundary, 30-second clock and orbital uplink.
// Three transparent draws, no lights, textures or per-frame GPU uploads.
import * as THREE from 'three/webgpu';
import type { World } from '../sim/world.ts';

type Point = [number, number, number];
const TAU = Math.PI * 2;
const polar = (r: number, a: number, y = 0): Point => [r * Math.sin(a), y, -r * Math.cos(a)];

class Ribbons {
  private xyz: number[] = [];
  private rgba: number[] = [];
  private vertex(p: Point, alpha: number) {
    this.xyz.push(...p);
    this.rgba.push(1, 1, 1, alpha);
  }

  quad(a: Point, b: Point, c: Point, d: Point, start: number, end = start) {
    this.vertex(a, start);
    this.vertex(b, start);
    this.vertex(c, end);
    this.vertex(c, end);
    this.vertex(d, end);
    this.vertex(a, start);
  }

  strip(start: number, end: number, r: number, r2: number, y: number, y2: number, alpha: number, fade = alpha) {
    this.quad(polar(r, start, y), polar(r, end, y), polar(r2, end, y2), polar(r2, start, y2), alpha, fade);
  }

  mesh(material: THREE.MeshBasicMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.rgba, 4));
    return new THREE.Mesh(g, material);
  }
}

export class RelayBeacon {
  readonly group = new THREE.Group();
  private readonly clock: THREE.Mesh;
  private readonly uplink: THREE.Mesh;
  private readonly material = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    depthWrite: false,
    transparent: true,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
  });

  constructor() {
    this.material.forceSinglePass = true;
    const boundary = new Ribbons(),
      clock = new Ribbons(),
      link = new Ribbons();
    for (let i = 0; i < 120; i++) {
      const a = (i * TAU) / 120,
        b = ((i + 1) * TAU) / 120;
      boundary.strip(a, b, 7, 6.89, 0, 0, 0.92);
      boundary.strip(a, b, 6.89, 6.2, 0, 0, 0.36, 0);
      boundary.strip(a, b, 7, 7, 0, 0.86, 0.42, 0);
      if (i % 5 === 0) {
        const major = i % 15 === 0;
        boundary.strip(a - 0.007, a + 0.007, 7, 7, 0, major ? 2.9 : 0.74, 0.9, 0);
        boundary.strip(a - 0.009, a + 0.009, 7, major ? 6.02 : 6.6, 0.012, 0.012, 0.85);
      }
    }
    for (let i = 0; i < 30; i++) {
      const a = (i * TAU) / 30;
      clock.strip(a + 0.012, a + TAU / 30 - 0.012, 5.91, 5.71, 0, 0, 0.96);
    }
    // Keep the middle open at eye level. The rotating double pyramid hangs clear of the firing lane.
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6,
        b = ((i + 1) * TAU) / 6;
      for (const side of [-1, 1]) {
        const y = 5.1 + side * 1.28;
        link.quad(polar(0.89, a, 5.1), polar(0.89, b, 5.1), [0, y, 0], [0, y, 0], 0.23, 0.04);
        link.quad(
          polar(0.9, a - 0.039, 5.1),
          polar(0.9, a + 0.039, 5.1),
          polar(0.035, a + 1.4, y),
          polar(0.035, a - 1.4, y),
          1,
        );
      }
      link.strip(a, b, 0.91, 0.91, 5.05, 5.15, 1);
      link.strip(a, b, 0.075, 0.075, 6.35, 34, 0.84, 0);
      link.strip(a, b, 0.48, 0.48, 6.35, 29, 0.09, 0);
      link.strip(a, b, 0.24, 0.24, 3.8, 0, 0.28, 0.01);
      for (let j = 0; j < 12; j++) {
        const arc = a + j * 0.056;
        link.strip(arc, arc + 0.056, 1.52, 1.41, 4.94, 5.03, 0.94);
        link.strip(arc, arc + 0.056, 2.82, 2.75, 0.02, 0.02, 0.66);
      }
    }
    this.clock = clock.mesh(this.material);
    this.uplink = link.mesh(this.material);
    this.group.add(boundary.mesh(this.material), this.clock, this.uplink);
  }

  update(r: NonNullable<World['relay']>, t: number) {
    this.group.position.set(r.x, r.y + 0.045, r.z);
    this.uplink.rotation.y = t * 0.86;
    this.clock.geometry.setDrawRange(0, Math.ceil(r.remaining) * 6);
    const contested = r.owner === -2;
    this.material.color.set(r.owner === 0 ? 0x38cfff : r.owner === 1 ? 0xff4937 : contested ? 0xffb11e : 0x68ffcf);
    this.material.color.multiplyScalar(contested ? 1.85 + 0.68 * Math.sin(t * 12) : 1.72 + 0.17 * Math.sin(t * 3));
  }

  dispose() {
    this.group.removeFromParent();
    for (const child of this.group.children) (child as THREE.Mesh).geometry.dispose();
    this.material.dispose();
  }
}
