import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The original district keeps the Studio collision proxy, while the visible landmark
 * is a tapered painted tower with recessed portholes and an iron gallery. */
export function beacon(scene: T.Scene, phone: boolean) {
  const parts: T.BufferGeometry[] = [];
  const facets = phone ? 20 : 36;
  const color = new T.Color();
  const cream = 0xffefd0,
    red = 0xb83225,
    iron = 0x182e38,
    gold = 0xeeae58;
  const tower = new T.Group();
  tower.position.set(-20, 0, -17);
  tower.name = 'North Quay light';
  function add(g: T.BufferGeometry, tint: number) {
    const pos = g.getAttribute('position');
    const rgb = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i);
      color.setHex(tint).multiplyScalar(0.96 + 0.04 * Math.sin(h * 7));
      color.toArray(rgb, i * 3);
    }
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    parts.push(g);
  }
  function ring(base: number, top: number, y: number, height: number, tint: number) {
    add(new T.CylinderGeometry(top, base, height, facets).translate(0, y, 0), tint);
  }
  const radius = (y: number) => 1.28 - y * 0.062;
  for (let i = 0; i < 5; i++) {
    const y = i * 1.92;
    ring(radius(y), radius(y + 1.92), y + 0.96, 1.92, i % 2 ? red : cream);
    ring(radius(y) + 0.035, radius(y) + 0.035, y + 0.046, 0.092, i ? (i % 2 ? red : cream) : iron);
    if (i === 0) continue;
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + 0.32;
      const z = radius(y + 0.95);
      add(new T.TorusGeometry(0.175, 0.04, 5, 14).translate(0, y + 0.95, z).rotateY(a), gold);
      add(
        new T.CylinderGeometry(0.164, 0.164, 0.055, 14)
          .rotateX(Math.PI / 2)
          .translate(0, y + 0.95, z)
          .rotateY(a),
        iron,
      );
    }
  }
  ring(1.38, 1.29, 0.155, 0.31, 0x635248);
  add(new T.BoxGeometry(0.94, 2.05, 0.32).translate(0, 1.04, 1.16), cream);
  add(new T.BoxGeometry(0.74, 1.89, 0.05).translate(0, 1.01, 1.34), iron);
  add(new T.SphereGeometry(0.046, 6, 4).translate(0.26, 0.97, 1.39), gold);
  ring(0.74, 1.36, 9.67, 0.32, cream);
  ring(1.42, 1.42, 9.88, 0.13, iron);
  ring(0.83, 0.77, 10.12, 0.36, red);
  ring(0.8, 0.8, 10.33, 0.08, gold);
  for (let j = 0; j < 16; j++) {
    const a = (j * Math.PI) / 8;
    add(new T.CylinderGeometry(0.024, 0.024, 0.79, 5).translate(1.33, 10.3, 0).rotateY(a), iron);
    if (j % 2 === 0) add(new T.CylinderGeometry(0.046, 0.046, 1.2, 6).translate(0.71, 10.9, 0).rotateY(a), iron);
  }
  for (const y of [10.28, 10.68])
    add(new T.TorusGeometry(1.33, 0.033, 5, facets).rotateX(Math.PI / 2).translate(0, y, 0), iron);
  ring(0.85, 0.85, 11.5, 0.12, iron);
  ring(1.02, 0.15, 11.9, 0.75, red);
  ring(0.058, 0.022, 12.64, 0.85, iron);
  add(new T.SphereGeometry(0.11, 9, 5).translate(0, 12.34, 0), gold);
  // A clustered crown silhouette replaces the five stacked blocks per cypress.
  const clusterCount = phone ? 21 : 44;
  for (const [i, x] of [-26, -17.5, -9, 9, 17.5, 26].entries()) {
    for (let j = 0; j < clusterCount; j++) {
      const h = j / clusterCount,
        a = 2.4 * j + i;
      const radius = 0.68 * Math.sqrt(1 - h);
      const offset = radius * (0.27 + 0.3 * Math.sin(j * 4.79));
      const g = new T.IcosahedronGeometry(1, 0);
      // Match the indexed tower parts when merging.
      g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, index) => index));
      g.scale(radius, 0.84 - 0.48 * h, radius)
        .rotateY(a)
        .translate(x + 20 + Math.cos(a) * offset, 1.79 + h * 2.9, 22.69 + Math.sin(a) * offset);
      add(g, [0x1d4a37, 0x326746, 0x356949, 0x4f7942, 0x738f52][Math.floor(h * 4 + 0.95 * Math.abs(Math.sin(j)))]);
    }
  }
  const geo = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.77 });
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = !phone;
  mesh.receiveShadow = !phone;
  tower.add(mesh);
  const lens = new T.Mesh(
    new T.CylinderGeometry(0.66, 0.66, 1.1, facets),
    new T.MeshStandardMaterial({ roughness: 0.17, color: 0xe3ab5c }),
  );
  lens.position.y = 10.92;
  tower.add(lens);
  const cone = new T.CylinderGeometry(2.1, 0.15, 23, 16, 1, true);
  const rgba = new Float32Array(cone.attributes.position.count * 4).fill(1);
  for (let i = 0; i < cone.attributes.position.count; i++)
    rgba[4 * i + 3] = cone.attributes.position.getY(i) > 0 ? 0 : 1;
  cone.setAttribute('color', new T.BufferAttribute(rgba, 4));
  cone.translate(0, 11.5, 0).rotateX(Math.PI / 2);
  const beam = new T.Mesh(
    cone,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      color: 0xffd998,
    }),
  );
  beam.position.y = 10.92;
  tower.add(beam);
  scene.add(tower);
  return {
    update(time: number, day: number, rain: number) {
      beam.rotation.y = time * 0.64;
      beam.material.opacity = (1 - day) * (0.115 + 0.085 * rain);
      beam.visible = beam.material.opacity > 0.005;
      lens.material.emissive.setRGB(6, 3.5, 0.9).multiplyScalar(1 - day);
    },
    dispose() {
      tower.removeFromParent();
      for (const o of [mesh, lens, beam]) {
        o.geometry.dispose();
        o.material.dispose();
      }
    },
  };
}
