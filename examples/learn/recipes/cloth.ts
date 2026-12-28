import { HemisphereLight, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { gpu } from 'fresnel-engine';
import * as people from 'fresnel-engine/characters';
import * as x from 'fresnel-engine/experimental';
import body from 'fresnel-engine/human.body';

/** A flag on its pole, and a sheet that somebody walks through and that then hangs still: one draw for both. */
export async function flagAndSheet() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const scene = new Scene(), camera = new PerspectiveCamera(50, 1, 0.1, 200), person = { position: new Vector3(6.9, 0, -2), quaternion: { x: 0, y: 0, z: 0, w: 1 } };
  // The flag flies in the wind up there; down in the yard the air is still.
  const cloths = new x.ClothSim({ capacity: 4, ground: () => 0, wind: (_x, y, _z, out) => { out.x = y > 4 ? 6 : 0; out.y = 0; out.z = y > 4 ? 2 : 0; } }), view = new x.ClothView(cloths);
  camera.position.set(4, 3, 13);
  camera.updateMatrixWorld();
  scene.add(view.mesh);
  const flag = cloths.add({ kind: 'flag', size: [2.4, 1.5], pins: 'left', place: (u, v) => [0.06 + u * 2.4, 6 - v * 1.5, 0] });
  const sheet = cloths.add({ kind: 'washing', size: [1.8, 1.5], pins: 'top', place: (u, v) => [6 + u * 1.8, 2.4 - v * 1.5, 0] });
  cloths.addBody({ kind: 'post', from: [0, 0, 0], to: [0, 6.3, 0], radius: 0.04 });
  cloths.addBody({ kind: 'post', on: person, from: [0, 0.3, 0], to: [0, 1.6, 0], radius: 0.25 });
  view.dress(flag, { colours: [0x1f4e8c, 0xf2efe6], pattern: 'cross' });
  let pushed = false;
  for (let i = 0; i < 900; i++) {
    if (i > 60 && i < 260) person.position.z += 1.4 / 60;
    cloths.update(1 / 60);
    pushed ||= i > 60 && !cloths.asleep(sheet);
    if (i % 60) continue;
    view.update(1 / 60, camera);
    renderer.render(scene, camera);
  }
  const result = { drawn: view.mesh.count, flies: !cloths.asleep(flag), pushed, still: cloths.asleep(sheet) };
  view.dispose();
  renderer.dispose();
  return result;
}

/** Somebody in a coat and a scarf turns in the wind. */
export async function dressed() {
  const { renderer } = await gpu.createGpuRenderer({ antialias: false });
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 0.1, 30), person = new people.MeasuredPerson(new people.BodyModel(body.slice().buffer), { height: 1.8 }), shape = people.measureBody(person), fabric = new people.ClothesMaterial();
  camera.position.set(0, 1.2, 4);
  const skin = new people.MeasuredSkin(person, shape, fabric, { clothes: [{ kind: 'bottom', colour: 0x2d3036 }, { kind: 'shoes', colour: 0x1b1a19 }, { kind: 'top', colour: 0x4b4335, thick: 0.016, sleeve: 1, hem: 0.03 }, { kind: 'belt', colour: 0x2a241b }] });
  const cloths = new x.ClothSim({ capacity: 4, columns: 20, rows: 9 }), view = new x.ClothView(cloths), hung = new people.HungClothes(cloths, skin, shape), coat = hung.hang({ kind: 'coat', length: 0.6 });
  view.dress(coat, { colours: [0x4b4335] });
  view.dress(hung.hang({ kind: 'scarf' }));
  scene.add(skin.mesh, view.mesh, new HemisphereLight(0xffffff, 0x777777, 3));
  cloths.setWind(3, 0);
  for (let i = 0; i < 120; i++) {
    skin.mesh.rotation.y = i / 60;
    hung.follow();
    cloths.update(1 / 60);
    view.update(1 / 60, camera);
  }
  renderer.render(scene, camera);
  const result = { cloths: view.mesh.count, waves: !cloths.asleep(coat) };
  hung.dispose();
  view.dispose();
  skin.dispose();
  renderer.dispose();
  return result;
}
