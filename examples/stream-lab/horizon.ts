import * as T from 'three/webgpu';
import {
  cameraPosition,
  dot,
  float,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import { river } from './terrain';

export const haze = 0xffc49f;
/** A low-cost dawn sky and reflected sun path with a shared direction. */
export function horizon(scene: T.Scene) {
  const sun = vec3(0.091, 0.145, -1).normalize();
  const skyMaterial = new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false });
  const d = positionLocal.normalize();
  const sep = dot(d, sun).clamp(0, 1);
  const zenith = smoothstep(0, 0.66, d.y);
  const horizon = uniform(new T.Color(haze)).rgb,
    blue = uniform(new T.Color(0x315583)).rgb;
  const silk = sin(
    d.y
      .mul(180)
      .add(d.x.mul(9))
      .add(sin(d.x.mul(13)).mul(2)),
  )
    .mul(0.3)
    .add(sin(d.y.mul(39).add(sin(d.x.mul(4)).mul(2))));
  const cloud = smoothstep(0.45, 1.4, silk)
    .mul(smoothstep(0.07, 0.26, d.y))
    .mul(0.18);
  const glow = smoothstep(0.0, 0.15, d.y);
  const air = mix(horizon, blue, zenith.pow(0.54));
  skyMaterial.colorNode = mix(air, vec3(1, 0.71, 0.58), cloud)
    .add(vec3(1, 0.35, 0.11).mul(sep.pow(17)).mul(glow).mul(0.43))
    .add(vec3(1, 0.49, 0.17).mul(sep.pow(120)).mul(glow).mul(0.94))
    .add(vec3(4.5, 3.8, 2.1).mul(smoothstep(0.99889, 0.99903, sep)));
  const sky = new T.Mesh(new T.SphereGeometry(1700, 48, 28), skyMaterial);
  sky.renderOrder = -10;
  scene.add(sky);
  const phase = uniform(0),
    offset = uniform(new T.Vector2());
  const waterMaterial = new T.MeshBasicNodeMaterial();
  const p = positionWorld.xz.add(offset);
  const eye = positionWorld.sub(cameraPosition).normalize();
  const line = sin(
    p.y
      .mul(2.38)
      .add(sin(p.x.mul(0.4)).mul(3.8))
      .add(phase),
  ).add(
    sin(
      p.y
        .mul(3.77)
        .add(p.x.mul(0.28))
        .add(sin(p.x.mul(0.68).add(p.y.mul(0.45))))
        .sub(phase.mul(1.2)),
    ),
  );
  const sparkle = smoothstep(0.76, 1.85, line);
  const reflection = dot(vec3(eye.x, eye.y.negate(), eye.z), sun).clamp(0, 1);
  const water = mix(uniform(new T.Color(0x0b4957)).rgb, uniform(new T.Color(0xeb9271)).rgb, eye.y.add(1).pow(6));
  const path = reflection.pow(75).mul(sparkle.mul(1.1).add(0.11));
  waterMaterial.colorNode = water.add(float(0.037).mul(sparkle)).add(vec3(2.2, 1.23, 0.46).mul(path));
  const lake = new T.Mesh(new T.PlaneGeometry(3000, 3000), waterMaterial);
  lake.rotation.x = -Math.PI / 2;
  scene.add(lake);
  return {
    update(camera: T.Camera, x: number, z: number, seconds: number) {
      sky.position.copy(camera.position);
      // Preserve ripple phase across floating-origin shifts for each periodic wave.
      offset.value.set(x % (Math.PI * 50), z % (Math.PI * 200));
      phase.value = seconds * 1.25;
    },
    dispose() {
      for (const obj of [sky, lake]) {
        obj.removeFromParent();
        obj.geometry.dispose();
        obj.material.dispose();
      }
    },
  };
}

/** Silk envelope, brass skirt, ropes and wicker basket. Keep one survey balloon up the channel. */
export function balloon(scene: T.Scene) {
  const profile = [
    [1.6, -9],
    [2, -8],
    [2.8, -6],
    [4.5, -4],
    [6.8, 0],
    [7.7, 3],
    [7.9, 5],
    [7.4, 7.7],
    [6.4, 9.6],
    [4.5, 11],
    [2, 11.8],
    [0, 12],
  ];
  const geometry = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    64,
  ).toNonIndexed();
  const pos = geometry.getAttribute('position'),
    rgb = new Float32Array(pos.count * 3),
    tint = new T.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const angle = Math.atan2(
      pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2),
      pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2),
    );
    const gore = Math.floor(((angle + Math.PI) * 8) / Math.PI);
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    tint.set(y < -6 || y > 11 ? 0x572b3a : gore % 2 ? 0xff7452 : 0xffda95);
    for (let j = i; j < i + 3; j++) {
      const a = Math.atan2(pos.getX(j), pos.getZ(j));
      const light = (0.52 + 0.5 * Math.sin(a + 0.4) + 0.28 * Math.cos(a * 16 + Math.PI)) * 0.54 + 0.5;
      rgb[j * 3] = tint.r * light;
      rgb[j * 3 + 1] = tint.g * light;
      rgb[j * 3 + 2] = tint.b * light;
    }
  }
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3));
  const silk = new T.MeshBasicMaterial({ vertexColors: true });
  const envelope = new T.Mesh(geometry, silk);
  const wicker = new T.MeshBasicMaterial({ color: 0x402633 });
  const basket = new T.Mesh(new T.BoxGeometry(2, 1.55, 2), wicker);
  basket.position.y = -13;
  envelope.add(basket);
  const ropeGeo = new T.CylinderGeometry(0.07, 0.07, 4.8, 4);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const rope = new T.Mesh(ropeGeo, wicker);
      rope.position.set(x, -10.6, z);
      envelope.add(rope);
    }
  scene.add(envelope);
  return {
    update(x: number, z: number, originX: number, originZ: number, t: number) {
      const station = Math.floor((z + 280) / 520) * 520 - 150;
      const bx = river(station) - 6;
      envelope.position.set(bx - originX, 69 + Math.sin(t * 0.55) * 2.1, station - originZ);
      envelope.rotation.y = t * 0.05;
      envelope.visible = station < z + 90 && Math.abs(x - bx) < 500;
    },
    dispose() {
      envelope.removeFromParent();
      for (const item of [geometry, ropeGeo, basket.geometry, silk, wicker]) item.dispose();
    },
  };
}
