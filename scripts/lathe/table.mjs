import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { modelLevels } from '../../src/experimental/imports/loadedModel.ts';

const angles = 8;
const turn = Math.PI * 2 / angles;
const tile = 128;

async function setup(bytes) {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  const scene = new T.Scene(), subject = gltf.scene;
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(tile, tile);
  const key = new T.DirectionalLight(0xfff6eb, 2.25);
  key.position.set(5, 8, 6);
  scene.add(subject, new T.HemisphereLight(0xfffaff, 0xc3cde0, 1.95), key);
  const mixer = new T.AnimationMixer(subject);
  const actor = re => {
    const clip = gltf.animations.find(c => re.test(c.name));
    return clip && mixer.clipAction(clip).play();
  };
  const stand = actor(/^idle(_loop)?$/i), walk = actor(/^walk(_loop)?$/i);
  function pose(step) {
    if (stand) stand.weight = step === null ? 1 : 0;
    if (walk) walk.weight = step === null ? 0 : 1;
    mixer.setTime((step ?? 0) * (walk?.getClip().duration ?? 1));
    subject.updateMatrixWorld(true);
    subject.traverse(o => { if (o.isSkinnedMesh) o.skeleton.update(); });
  }
  pose(null);
  return { scene, subject, renderer, gltf, pose };
}

export async function bake(bytes) {
  const { scene, subject, renderer, pose } = await setup(bytes);
  const canvas = document.createElement('canvas');
  canvas.width = tile * angles;
  canvas.height = tile * 3;
  const ctx = canvas.getContext('2d');
  const poses = [null, 0, .5], bounds = new T.Box3();
  for (const step of poses) {
    pose(step);
    bounds.expandByObject(subject, true);
  }
  const center = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3());
  const span = Math.max(size.y, Math.hypot(size.x, size.z)) * 1.09;
  const r = span / 2;
  const camera = new T.OrthographicCamera(-r, r, r, -r, .001, span * 4);
  for (const [row, step] of poses.entries()) {
    pose(step);
    for (let col = 0; col < angles; col++) {
      camera.position.set(Math.sin(turn * col), 0, Math.cos(turn * col)).multiplyScalar(span * 2).add(center);
      camera.lookAt(center);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, col * tile, row * tile);
    }
  }
  renderer.dispose();
  return { png: canvas.toDataURL().split(',')[1], center: center.toArray(), span };
}
