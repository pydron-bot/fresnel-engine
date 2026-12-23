import * as THREE from 'three/webgpu';
import { dot, float, getViewPosition, mix, normalize, screenUV, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import type { PostEffect } from '../../src/webgpu';

/** A low winter skyline for the photo match. Local -Z follows the carriageway.
 * Batch the silhouettes by shape, including the little running lights. */
export function createHighway(): THREE.Group {
  const road = new THREE.Group();
  road.name = 'Highway';
  let seed = 188;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const boxes: { matrix: THREE.Matrix4; color: number }[] = [];
  const crowns: typeof boxes = [];
  const pose = new THREE.Object3D();
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, roll = 0, round = false) {
    pose.position.set(x, y, z);
    pose.scale.set(w, h, d);
    pose.rotation.set(0, round ? random() * Math.PI : 0, roll);
    pose.updateMatrix();
    (round ? crowns : boxes).push({ matrix: pose.matrix.clone(), color });
  }

  const grass = 0x383328, black = 0x22262a, steel = 0x434a50, concrete = 0x636b71;
  // Leave openings for the two road surfaces. Long coplanar triangles at
  // grazing angles can otherwise obscure entire lanes on mobile GPUs.
  box(0, -3, 0, 6000, 2, 6000, grass);
  box(-7.875, -1.04, 0, 8.25, 2, 1400, grass);
  box(-524, -1.04, 0, 1000, 2, 1400, grass);
  box(508.25, -1.04, 0, 1000, 2, 1400, grass);
  // Slightly mottled asphalt and wheel tracks. Paint on the same surface so
  // distant lane markings stay filtered even at grazing angles.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 512;
  const ctx = tile.getContext('2d')!;
  ctx.fillStyle = '#52585a';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2; i++) {
    for (const offset of [0.31, 0.69]) {
      const x = 64 + (i + offset) * 192;
      const track = ctx.createLinearGradient(x - 22, 0, x + 22, 0);
      track.addColorStop(0, '#10151a00');
      track.addColorStop(0.5, '#10151a24');
      track.addColorStop(1, '#10151a00');
      ctx.fillStyle = track;
      ctx.fillRect(x - 22, 0, 44, 512);
    }
  }
  ctx.fillStyle = '#343738';
  ctx.fillRect(0, 0, 58, 512);
  ctx.fillRect(456, 0, 56, 512);
  ctx.fillStyle = '#a38031';
  ctx.fillRect(61, 0, 6, 512);
  ctx.fillStyle = '#939d9f';
  ctx.fillRect(253, 38, 6, 136);
  ctx.fillRect(445, 0, 6, 512);
  for (let i = 0; i < 47000; i++) {
    ctx.fillStyle = random() < 0.5 ? '#07090418' : '#ffffff0b';
    ctx.fillRect(random() * 512, random() * 512, 1, 1 + random() * 6);
  }
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.y = 100;
  texture.anisotropy = 4;
  const lanes = new THREE.Mesh(new THREE.PlaneGeometry(12, 1400, 1, 100), new THREE.MeshBasicNodeMaterial({ map: texture }));
  lanes.rotation.x = -Math.PI / 2;
  lanes.position.x = 2.25;
  road.add(lanes);
  const opposing = lanes.clone();
  opposing.position.x = -18;
  opposing.rotation.z = Math.PI;
  road.add(opposing);
  // Median cables, bridge, rails and approach banks.
  for (let i = -24; i < 52; i++) box(-6.6, 0.36, -i * 5, 0.09, 0.9, 0.1, steel);
  for (const h of [0.37, 0.57, 0.77]) box(-6.6, h, -68, 0.035, 0.03, 380, black);
  box(0, 6.3, -290, 130, 1.4, 13, black);
  box(0, 7.2, -290, 130, 0.4, 13, concrete);
  for (const x of [-28, -9, 12]) box(x, 3, -290, 1.6, 6, 10, steel);
  for (const side of [-1, 1]) {
    box(side * 79 - 8, 3.4, -290, 92, 7, 40, grass);
    box(side * 28 - 8, 3.1, -290, 14, 4, 40, grass, side * 0.52);
  }
  for (let x = -65; x <= 65; x += 4) box(x, 7.9, -284, 0.12, 1.2, 0.12, black);
  box(0, 8.5, -284, 130, 0.14, 0.14, steel);

  // Trucks, including the oncoming tractor with marker lights.
  function truck(x: number, z: number, dir: number) {
    box(x, 0.8, z, 2.5, 0.56, 16, black);
    box(x, 2.62, z - dir * 2, 2.54, 3.05, 12.2, concrete);
    box(x, 1.8, z + dir * 5.8, 2.45, 3, 2.9, 0x31476b);
    box(x, 1, z + dir * 7.3, 2.38, 1.15, 1.8, steel);
    box(x, 2.44, z + dir * 7.27, 2.2, 0.95, 0.1, black);
    for (const s of [-1, 1]) {
      for (const axle of [-7, -5.7, 2, 3.3, 7]) box(x + s, 0.5, z + dir * axle, 0.46, 1, 1, black);
      box(x + s, 1, z + dir * 8.23, 0.27, 0.16, 0.1, 0xfff4c4);
      box(x + s, 0.92, z - dir * 8.12, 0.28, 0.17, 0.1, 0xff3311);
      box(x + s * 1.19, 2.62, z - dir * 8.12, 0.09, 3, 0.1, steel);
    }
  }
  truck(4.5, -109, -1);
  truck(-15.75, -75, 1);
  for (const [x, z] of [[0, -149], [4.5, -224], [-20, -134], [-16, -200], [-20, -46]]) {
    box(x, 0.61, z, 2, 0.98, 4.6, black);
    box(x, 1.22, z, 1.7, 0.64, 2.7, steel);
    for (const s of [-1, 1]) box(x + s * 0.78, 0.85, z + 2.32, 0.34, 0.14, 0.08, x < 0 ? 0xfff0be : 0xee3014);
  }

  // Grassy cuttings leading up to the service road.
  box(32, -1, -188, 43, 3, 220, grass, 0.105);
  box(90, 1, -188, 74, 4, 220, grass);
  for (let i = 0; i < 19; i++) {
    box(14 + i * 2, 0.85 + i * 0.16, -132 - i * 6, 0.13, 1.42, 0.16, steel);
  }
  // A service plaza, high signs, lights and a distant water tower.
  for (const [x, z, h] of [[-50, -156, 15], [-46, -205, 14], [-40, -168, 10], [55, -238, 16]]) {
    box(x, h / 2, z, 0.55, h, 0.55, black);
    box(x, h, z, 6.4, 3.5, 1, 0x1e2d35);
    box(x, h - 1.5, z + 0.51, 6, 0.24, 0.1, concrete);
  }
  box(-46, 14, -204.4, 4.4, 1.1, 0.2, 0xff3020);
  for (let i = 0; i < 12; i++) {
    const z = -110 - i * 15;
    box(-75 - random() * 25, 1.7, z - 44, 13, 1.8 + random() * 3, 12, i % 2 ? steel : black);
    box(-39, 5, z, 0.14, 10, 0.14, black);
    box(-39, 10, z, 0.62, 0.2, 0.45, 0xffdf91);
  }
  for (let i = 0; i < 8; i++) {
    box(-63, 2.2, -176 - i * 3, 0.5, 3, 0.6, steel);
    box(-53, 3, -176 - i * 3, 0.6, 0.46, 1.7, 0xffdf91);
  }
  box(-58, 4.9, -186, 14, 1, 28, 0x752f23);
  box(101, 23, -346, 5.2, 3.6, 5.2, steel, 0, true);
  for (const side of [-1, 1]) box(101 + side * 3, 11, -346, 0.6, 22, 0.65, black, side * 0.08);
  for (let i = 0; i < 250; i++) {
    const x = (i % 2 ? -1 : 1) * (35 + random() * 420);
    const z = -180 - random() * 440, h = 2 + random() * 10;
    box(x, h * 0.3, z, h * 0.08, h * 0.65, h * 0.08, black);
    box(x, h * 0.74, z, h * 0.46, h * 0.47, h * 0.38, i % 3 ? 0x1c211c : 0x252621, 0, true);
  }
  const material = new THREE.MeshBasicNodeMaterial();
  function batch(geometry: THREE.BufferGeometry, entries: typeof boxes) {
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    entries.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    road.add(mesh);
  }
  batch(new THREE.BoxGeometry(), boxes);
  batch(new THREE.DodecahedronGeometry(1), crowns);
  return road;
}

/** Split-tone the exposed image like the winter reference. Preserve the
 * blues of open sky and roll the warmer highlights toward pale gold. */
export const lastLight: PostEffect = (input, { camera }) => {
  // Graduate the filter relative to the horizon, even when looking around.
  const ray = getViewPosition(screenUV, float(0.5), uniform(camera.projectionMatrixInverse));
  const elevation = normalize(uniform(camera.matrixWorld).mul(vec4(ray, 0)).xyz).y;
  const high = smoothstep(0.19, 0.49, elevation);
  const rgb = input.rgb;
  const value = dot(rgb, vec3(0.27, 0.62, 0.11));
  const blue = smoothstep(0.01, 0.14, rgb.b.sub(rgb.r));
  const shadow = mix(vec3(0.13, 0.22, 0.29), vec3(0.26, 0.34, 0.4), high).mul(value.mul(2.5));
  const light = mix(vec3(0.52, 0.54, 0.55), vec3(1.15, 0.96, 0.64), smoothstep(0.59, 0.84, value.add(high.mul(0.105))));
  const clouds = mix(shadow, light, smoothstep(0.39, 0.71, value.add(high.mul(0.1))));
  const sky = rgb.mul(vec3(0.84, 1.07, 1.1));
  const print = mix(clouds, sky, blue);
  return vec4(mix(rgb, print, smoothstep(0.18, 0.38, value).mul(smoothstep(0, 0.06, elevation))), input.a);
};
