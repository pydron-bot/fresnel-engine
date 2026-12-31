import * as T from 'three/webgpu';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { crate, type Street } from './street';

export function market(scene: T.Scene, small: boolean) {
  const sun = new T.DirectionalLight(0xffe2af, 2.4),
    sky = new T.HemisphereLight(0xfff6ee, 0xc2a8a6, 1.65);
  sun.position.set(7, 11, 5);
  scene.add(sun, sky);
  scene.background = new T.Color(0xffebc7);
  // A single instance batch for masonry, paving, shades, joinery and painted markings.
  const blocks = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), 1800);
  scene.add(blocks);
  let count = 0;
  const obj = new T.Object3D();
  function box(x: number, y: number, z: number, w: number, h: number, d: number, c: number, pitch = 0) {
    obj.rotation.x = pitch;
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    blocks.setMatrixAt(count, obj.matrix);
    blocks.setColorAt(count++, new T.Color(c));
  }
  box(0, -0.26, 0, 94, 0.36, 54, 0x455463);
  for (const sign of [-1, 1]) {
    box(0, -0.135, sign * 7.33, 90, 0.24, 12, 0xb0a59a);
    for (let i = -21; i <= 21; i++) {
      box(i * 1.1, 0.001, sign * 1.32, 1.08, 0.07, 0.18, 0xe2d9c3);
      box(i * 1.1, 0.001, sign * 3, 0.015, 0.012, 3.22, 0x998e83);
    }
    for (let i = -10; i <= 10; i++) box(i * 2, -0.07, sign * 1.03, 1.95, 0.013, 0.048, 0xffc869);
  }
  for (let i = 0; i < 7; i++) box(5, -0.06, -0.96 + i * 0.32, 1.5, 0.015, 0.17, 0xe6ddcb);
  // Low planters and slatted seats frame the camera side of the square.
  for (let k = -3; k <= 3; k++) {
    const x = k * 4.2;
    for (let j = 0; j < 5; j++) box(x, 0.43, 4.77 + j * 0.14, 2.2, 0.09, 0.12, 0xaa5d34);
    for (const dx of [-0.79, 0.79]) box(x + dx, 0.21, 5.05, 0.12, 0.42, 0.62, 0x263b43);
    box(x + 2.1, 0.23, 5.05, 1.4, 0.45, 0.93, 0xe2ccaf);
    for (let j = -3; j <= 3; j++) {
      const a = x + 2.1 + j * 0.16;
      box(a, 0.58, 5, 0.17, 0.34 + Math.cos(j) * 0.14, 0.6, j % 2 ? 0x41855b : 0x365e4d);
      box(a, 0.81, 5 + 0.14 * Math.sin(j), 0.15, 0.13, 0.12, j % 2 ? 0xf4ce53 : 0xf68b6f);
    }
  }
  const frame = 0x173b44,
    cream = 0xf5e4c6;
  for (let i = -4; i <= 4; i++) {
    const x = i * 5.3;
    const paint = [0xe98960, 0xd1a466, 0x71a99c, 0xf1c989, 0xd88f79][(i + 5) % 5];
    const stripe = [0xb84132, 0x146a67, 0xcf8437][(i + 6) % 3];
    box(x, 4, -7, 5.29, 9, 4, paint);
    box(x, 3.1, -4.96, 5.3, 0.25, 0.4, cream);
    for (const dx of [-1.65, 0, 1.65]) {
      for (const y of [1.36, 4.65, 7.3]) {
        box(x + dx, y, -4.95, 1.52, 2.25, 0.13, cream);
        box(x + dx, y, -4.86, 1.36, 2.12, 0.11, frame);
        box(x + dx, y, -4.795, 1.2, 1.96, 0.03, y > 3 ? 0x375668 : 0x466d71);
        box(x + dx, y + 0.37, -4.77, 1.3, 0.09, 0.06, frame);
        box(x + dx, y, -4.76, 0.066, 2, 0.055, frame);
        box(x + dx, y - 1.06, -4.73, 1.62, 0.12, 0.34, cream);
      }
    }
    for (let j = -7; j <= 7; j++) {
      const color = j % 2 === 0 ? stripe : cream;
      box(x + j * 0.32, 2.88, -4.25, 0.321, 0.09, 1.39, color, 0.27);
      box(x + j * 0.32, 2.59, -3.59, 0.321, 0.23, 0.075, color);
    }
  }
  for (const x of [-12, -6.6, -2.65, 2.65, 7.95, 13.25]) {
    box(x, 0.24, -4.32, 0.68, 0.48, 0.71, 0x92432d);
    for (let i = -2; i <= 2; i++)
      box(x + i * 0.119, 0.54, -4.3, 0.1, 0.62 + Math.cos(i) * 0.24, 0.37, 0x497844);
  }
  const signs = document.createElement('canvas');
  signs.width = 2048;
  signs.height = 128;
  const ctx = signs.getContext('2d')!;
  ctx.fillStyle = '#173739';
  ctx.fillRect(0, 0, 2048, 128);
  ctx.fillStyle = '#fff0c4';
  ctx.font = '700 70px Georgia';
  ctx.textAlign = 'center';
  ['BLOOM', 'ROAST', 'PANTRY', 'CITRUS', 'BAKERY'].forEach((text, i) =>
    ctx.fillText(text, ((i + 0.5) * 2048) / 5, 82),
  );
  const map = new T.CanvasTexture(signs);
  map.colorSpace = T.SRGBColorSpace;
  const sign = new T.Mesh(new T.PlaneGeometry(26.5, 0.66), new T.MeshLambertMaterial({ map }));
  sign.position.set(0, 3.56, -4.42);
  scene.add(sign);
  const lamps = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial({ color: 0xffd388 }), 9);
  for (let i = -4; i <= 4; i++) {
    obj.position.set(i * 5.3, 2.07, -4.45);
    obj.scale.set(3.6, 0.16, 0.12);
    obj.updateMatrix();
    lamps.setMatrixAt(i + 4, obj.matrix);
  }
  scene.add(lamps);
  blocks.count = count;
  const a = buildVehicle('coupe', { seed: 39, paintHex: 0xff582a }, { lod: 'near' }).combined;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(a.positions, 3));
  geometry.setAttribute('normal', new T.BufferAttribute(a.normals, 3));
  geometry.setAttribute('color', new T.BufferAttribute(a.colors!, 3));
  geometry.setIndex(new T.BufferAttribute(a.indices, 1));
  const car = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32 }));
  car.rotation.y = Math.PI / 2;
  const cargo = new T.Group();
  for (let i = 0; i < 5; i++) {
    const core = !i;
    const mesh = new T.Mesh(
      new T.BoxGeometry(core ? 0.74 : 0.78, core ? 0.74 : 0.08, core ? 0.74 : 0.78),
      new T.MeshLambertMaterial({ color: core ? 0xba6624 : 0xffc261 }),
    );
    mesh.position.y = i % 2 ? -0.29 : i > 0 ? 0.29 : 0;
    if (i > 2) {
      mesh.rotation.z = Math.PI / 2;
      mesh.position.x = mesh.position.y;
      mesh.position.y = 0;
    }
    cargo.add(mesh);
  }
  const ring = (color: number) => {
    const r = new T.Mesh(
      new T.RingGeometry(0.92, 1, 64),
      new T.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    );
    r.rotation.x = -Math.PI / 2;
    scene.add(r);
    return r;
  };
  const wave = ring(0xffd46d),
    marker = ring(0x72ffeb);
  scene.add(car, cargo);
  const drops = new Float32Array((small ? 420 : 950) * 6);
  for (let n = 0; n < drops.length; n += 6) {
    drops[n] = (Math.random() - 0.5) * 31;
    drops[n + 1] = Math.random() * 12;
    drops[n + 2] = (Math.random() - 0.5) * 14;
    drops[n + 3] = drops[n] + 0.052;
    drops[n + 4] = drops[n + 1] - 0.27;
    drops[n + 5] = drops[n + 2];
  }
  const rain = new T.LineSegments(
    new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(drops, 3)),
    new T.LineBasicMaterial({ color: 0xbce9ff, transparent: true, opacity: 0.48 }),
  );
  scene.add(rain);
  return (s: Street, dt: number) => {
    const light = Math.max(0, Math.cos(((s.hour - 12) * Math.PI) / 12));
    sun.intensity = (s.rain ? 0.48 : 2.5) * light;
    sky.intensity = (s.rain ? 0.75 : 1.18) * light + 1.06;
    sky.color.set(s.rain ? 0xabceff : light < 0.3 ? 0x8d9fff : 0xfff6ee);
    lamps.visible = light < 0.68 || s.rain;
    rain.visible = s.rain;
    if (s.rain) {
      for (let n = 1; n < drops.length; n += 6) {
        drops[n] = (drops[n] + 12 - 10 * dt) % 12;
        drops[n + 3] = drops[n] - 0.27;
      }
      rain.geometry.attributes.position.needsUpdate = true;
    }
    car.visible = s.car.state !== 'away';
    car.position.set(s.car.x, -0.06, s.car.z);
    cargo.visible = s.drop >= 0;
    cargo.position.set(crate.x, 0.395 + Math.max(0, 3.14 - 4.905 * s.drop * s.drop), crate.z);
    cargo.rotation.y = Math.min(s.drop, 0.8);
    marker.position.set(s.player.x, 0.06, s.player.z);
    marker.scale.setScalar(0.58);
    const w = s.wave;
    wave.visible = !!w && w.age < 2.5;
    if (w) {
      wave.position.set(w.x, 0.05, w.z);
      wave.scale.setScalar(0.2 + 5 * w.age);
      wave.material.opacity = 0.42 * (1 - w.age / 2.5);
    }
  };
}
