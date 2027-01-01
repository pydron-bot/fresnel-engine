import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as T from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WIND, gust, survivor } from './squall';

export async function station(scene: T.Scene) {
  const loader = new GLTFLoader();
  const [{ scene: coast }, { scene: sea }] = await Promise.all([
    loader.loadAsync(new URL('../../external/storm-rescue/public/models/coast.glb', import.meta.url).href),
    loader.loadAsync(new URL('../../external/storm-rescue/public/models/sea.glb', import.meta.url).href),
  ]);
  const paint = new T.MeshLambertMaterial({ vertexColors: true }),
    glow = new T.MeshBasicMaterial({ vertexColors: true });
  const place = (id: string, x: number, y: number, z: number, scale = 1) => {
    const source = coast.getObjectByName(id) ?? sea.getObjectByName(id);
    if (!source) throw Error('Missing model ' + id);
    const object = source.clone();
    object.traverse((m) => {
      if (m instanceof T.Mesh) m.material = m.material.name === 'glow' ? glow : paint;
    });
    object.position.set(x, y, z);
    object.scale.setScalar(scale);
    scene.add(object);
    return object;
  };
  const solid = (
    geometry: T.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    lit = true,
    parent: T.Object3D = scene,
  ) => {
    const obj = new T.Mesh(geometry, lit ? new T.MeshLambertMaterial({ color }) : new T.MeshBasicMaterial({ color }));
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  };
  // A reduced harbour around the western tip. The same coastal kit as the game.
  for (let i = 0; i < 12; i++) {
    const x = -30 - i * 4.3;
    const rock = place(i % 2 ? 'rock_b' : 'rock_a', x, -0.2, 262 - i * 1.35, 4.1);
    rock.rotation.y = i * 1.5;
  }
  for (let i = 0; i < 9; i++) {
    place('rock_c', 9 + i * 16, -1, 335 + Math.cos(i) * 10, 13 + (i % 3) * 6);
  }
  place('lighthouse', -37, 2, 260, 0.46);
  place('cottage_a', -45, 2, 258, 0.72);
  const boat = place('fishing_boat', -5, 0.2, 289);
  boat.rotation.y = 1.3;
  const buoy = place('buoy_port', -23, 0, 274);
  // Cull the grove together. A bending crown must never lose just its tip.
  const parts = [new T.CylinderGeometry(0.1, 0.25, 6, 6).translate(0, 3, 0)];
  for (let j = 0; j < 3; j++) parts.push(new T.ConeGeometry(1.55 - 0.31 * j, 3.5, 8).translate(0, 3.3 + 1.51 * j, 0));
  for (const [i, g] of parts.entries()) {
    const c = new T.Color(!i ? 0x473328 : i % 2 ? 0x33534e : 0x2a514e);
    const a = new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let j = 0; j < a.count; j++) a.setXYZ(j, c.r, c.g, c.b);
    g.setAttribute('color', a);
  }
  const grove = new T.InstancedMesh(mergeGeometries(parts), paint, 6);
  for (const g of parts) g.dispose();
  grove.boundingSphere = new T.Sphere(new T.Vector3(-42, 4, 258), 17);
  scene.add(grove);
  const tree = new T.Object3D();
  solid(new T.CylinderGeometry(0.055, 0.085, 7, 8), 0xb0b6b6, -29, 5, 262);
  const flag = solid(new T.PlaneGeometry(1, 1, 16, 1), 0xff5827, -29, 8.45, 262, false);
  flag.material.side = T.DoubleSide;
  flag.frustumCulled = false;
  const gulls = Array.from({ length: 5 }, (_, i) => {
    const body = place('gull_body', 0, 0, 0);
    const wings = place('gull_wings', 0, 0, 0);
    body.rotation.y = wings.rotation.y = Math.atan2(WIND.x, WIND.z) + Math.PI;
    return { body, wings };
  });
  const person = new T.Group();
  scene.add(person);
  const coat = solid(new T.CapsuleGeometry(0.25, 0.28, 5, 12), 0xff5808, 0, 0.14, 0, false, person);
  solid(new T.SphereGeometry(0.17, 12, 10), 0xf6bb8e, 0, 0.65, 0, true, person);
  solid(new T.SphereGeometry(0.194, 14, 8, 0, Math.PI * 2, 0, 1.55), 0xffb02b, 0, 0.685, 0, false, person);
  for (const side of [-1, 1]) {
    const sleeve = solid(new T.CapsuleGeometry(0.09, 0.43, 4, 9), 0xff5821, 0.32 * side, 0.4, 0, false, person);
    sleeve.rotation.z = -side * 0.55;
    solid(new T.BoxGeometry(0.09, 0.21, 0.1), 0xfff3ae, side * 0.13, 0.35, -0.2, false, person);
  }
  function pose(t: number, front: boolean, height: (x: number, z: number) => number) {
    person.position.set(survivor.x, height(survivor.x, survivor.z) + 0.11, survivor.z);
    coat.rotation.z = Math.cos(4 * t) * 0.07;
    for (const obj of [buoy, boat]) obj.position.y = height(obj.position.x, obj.position.z);
    const strength = (x: number, z: number) => (front ? gust(t, x, z) : 0.2 + 0.2 * Math.sin(t * 2 + x));
    const f = flag.geometry.attributes.position;
    const wind = strength(-29, 262);
    for (let i = 0; i < f.count; i++) {
      const u = (i % 17) / 16,
        pace = t * 9 - u * 6,
        reach = u * (1.9 + 1.25 * wind);
      const wobble = u * (1 - 0.5 * wind) * 0.46 * Math.sin(pace);
      f.setXYZ(
        i,
        reach * WIND.x - wobble * WIND.z,
        -Math.floor(i / 17) * 1.15 - u * (1 - wind) * 0.8 + 0.11 * u * Math.cos(pace),
        reach * WIND.z + wobble * WIND.x,
      );
    }
    f.needsUpdate = true;
    for (let i = 0; i < grove.count; i++) {
      tree.position.set(-32 - i * 4.1, 1.3, 261 - 1.3 * i);
      tree.scale.setScalar(0.64 + 0.21 * Math.cos(i * 9));
      const bend = 0.04 + 0.22 * strength(tree.position.x, tree.position.z);
      tree.rotation.set(WIND.z * bend, 0, -WIND.x * bend);
      tree.updateMatrix();
      grove.setMatrixAt(i, tree.matrix);
    }
    grove.instanceMatrix.needsUpdate = true;
    gulls.forEach(({ body, wings }, i) => {
      const x = -29 + 2.5 * t + 1.45 * i,
        z = 271 + (2.5 * t * WIND.z) / WIND.x + Math.sin(i * 6.8) * 3;
      const g = strength(x, z);
      body.position.set(x, 5.8 + 0.52 * Math.sin(2 * t + i) + i * 0.37 + g * 1.7, z);
      wings.position.copy(body.position);
      body.rotation.z = wings.rotation.z = g * 0.67 - 0.23;
      wings.scale.y = 0.7 + 1.5 * Math.sin(t * 7 + i);
    });
  }
  return { pose, person };
}
