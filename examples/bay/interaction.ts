import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHumanoid, buildHumanoidRig, createRouteLocomotion } from '../../src/kits/characters/index';
import { createReachLayer } from '../../src/kits/characters/reach';
import { addCharacterDetail } from './characterDetail';
import { footShadows } from './footShadows';

type Button = 0 | 1 | 2;
const end = { x: -50.4, z: -5.55 };
const levels = [1.092, 1.31, 1.528];
const smooth = T.MathUtils.smoothstep;

// All fixed details of the brass-trimmed call station share one draw. Only the plungers move.
function callStation(phone: boolean) {
  const post = new T.Group();
  post.name = 'Quay call station';
  post.position.set(end.x + 0.569, 0, end.z + 0.252);
  post.rotation.y = 1.8;
  const parts: T.BufferGeometry[] = [];
  const navy = 0x193246,
    brass = 0xc08b49,
    enamel = 0xe7d9bc;
  const segments = phone ? 16 : 32;
  function add(g: T.BufferGeometry, tint: number, y: number, z: number) {
    const rgb = new T.Color(tint);
    const n = g.attributes.position.count;
    const color = new T.BufferAttribute(new Float32Array(3 * n), 3);
    for (let i = 0; i < n; i++) color.setXYZ(i, rgb.r, rgb.g, rgb.b);
    g.setAttribute('color', color);
    parts.push(g.translate(0, y, z));
  }
  add(new T.CylinderGeometry(0.057, 0.087, 1, segments), navy, 0.5, 0.108);
  add(new T.CylinderGeometry(0.137, 0.16, 0.073, segments), navy, 0.037, 0.108);
  for (const y of [0.12, 0.85, 0.895]) add(new T.CylinderGeometry(0.094, 0.094, 0.026, segments), brass, y, 0.108);
  add(new T.BoxGeometry(0.283, 0.777, 0.157), navy, 1.31, 0.117);
  add(new T.BoxGeometry(0.24, 0.727, 0.022), enamel, 1.31, 0.028);
  add(new T.BoxGeometry(0.304, 0.03, 0.195), brass, 1.696, 0.107);
  const cap = new T.CylinderGeometry(0.066, 0.066, 0.028, segments).rotateX(Math.PI / 2);
  const buttons = levels.map((y, i) => {
    add(new T.CylinderGeometry(0.086, 0.086, 0.023, segments).rotateX(Math.PI / 2), navy, y, 0.009);
    add(new T.TorusGeometry(0.078, 0.007, 6, segments), brass, y, -0.002);
    const lamp = new T.Mesh(cap, new T.MeshStandardMaterial({ color: 0x142d38, roughness: 0.27 }));
    lamp.position.set(0, y, 0);
    lamp.name = 'Call ' + i;
    post.add(lamp);
    return lamp;
  });
  const housing = new T.Mesh(
    mergeGeometries(parts),
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.36, roughness: 0.43 }),
  );
  for (const g of parts) g.dispose();
  housing.castShadow = !phone;
  post.add(housing);
  return {
    post,
    buttons,
    dispose() {
      housing.geometry.dispose();
      housing.material.dispose();
      cap.dispose();
      for (const { material } of buttons) material.dispose();
      post.removeFromParent();
    },
  };
}

/** Walk the curve, track the lamp, touch the switch, then release before moving to another level. */
export function createInteraction(scene: T.Scene, phone: boolean) {
  const actor = new T.Group();
  actor.name = 'Quay operator';
  const station = callStation(phone);
  const asset = buildHumanoid('Quay operator', { palette: {}, walkSpeed: 1.1 });
  const rig = buildHumanoidRig(asset.dims);
  // The dressed actor owns its meshes. Only the proportions and clips are needed from the asset.
  for (const part of asset.parts) part.geometry.dispose();
  const undress = addCharacterDetail(rig, phone);
  actor.add(rig.root);
  scene.add(actor, station.post);
  const shadow = footShadows(actor, rig);
  const route = createRouteLocomotion(actor, rig, asset, {
    points: [
      { x: -53.3, z: -6.82 },
      { x: -52.52, z: -6.81 },
      { x: -51.63, z: -6.08 },
      { x: -50.96, z: -5.6 },
      end,
    ],
    heightAt: () => 0,
    speed: 1.13,
    stepLength: 0.43,
  });
  // The longest finger extends 159 mm from the wrist, with a further 9 mm of fingertip padding.
  const reach = createReachLayer(rig, 'R', { x: 0.029, y: -0.168, z: 0.014 });
  const rotation = station.post.quaternion
    .clone()
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2));
  const point = new T.Vector3(),
    contact = new T.Vector3();
  let time = 1.03 - route.report().duration,
    target: Button = 1,
    pinned: Button | undefined;
  let weight = 0,
    error = 0,
    pressed = false,
    disposed = false;
  function sample() {
    const gaze = smooth(time, -0.62, 0.15) - smooth(time, 2.25, 2.85);
    weight = smooth(time, 0, 1.19) - smooth(time, 1.87, 2.63);
    const stroke = 0.012 * (smooth(time, 1.19, 1.34) - smooth(time, 1.69, 1.84));
    // Leave space for the fingers to pass the lower buttons before the final forward press.
    const gap = 0.09 * (1 - weight ** 7);
    station.post.localToWorld(point.set(0, levels[target], stroke - 0.014 - gap));
    reach.apply(point, rotation, weight, gaze);
    station.post.localToWorld(point.set(0, levels[target], stroke - 0.014));
    rig.bones.handR.localToWorld(contact.set(0.029, -0.168, 0.014));
    error = point.distanceTo(contact);
    pressed = stroke > 0.009 && error < 0.006;
    for (let i = 0; i < station.buttons.length; i++) {
      const button = station.buttons[i];
      button.position.z = i === target ? stroke : 0;
      button.material.emissive.setHex(i !== target ? 0 : pressed ? 0x29ffbb : 0xff9314);
      button.material.emissiveIntensity = pressed ? 2.8 : 1.65;
    }
    shadow.update();
  }
  sample();
  return {
    setTarget(index: Button) {
      if (disposed) return;
      if (!Number.isInteger(index) || index < 0 || index > 2) throw RangeError('Invalid call button');
      pinned = index;
      if (weight === 0) {
        target = index;
        if (time > 0) time = 0;
      }
    },
    update(dt: number) {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return;
      reach.restore();
      route.update(dt);
      time += dt;
      if (time >= 2.95) {
        const cycles = Math.floor(time / 2.95);
        time -= cycles * 2.95;
        target = pinned ?? (((target + cycles) % 3) as Button);
      }
      sample();
    },
    report() {
      const { x, z, speed } = route.report();
      const phase =
        time < 0 ? 'Approach' : time < 1.19 ? 'Reach' : pressed ? 'Pressed' : time < 1.84 ? 'Contact' : 'Release';
      return { x, z, speed, phase, weight, error, pressed, target };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reach.restore();
      route.dispose();
      shadow.dispose();
      station.dispose();
      undress();
      actor.removeFromParent();
    },
  };
}
