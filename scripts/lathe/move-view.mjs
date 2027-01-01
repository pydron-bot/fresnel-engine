import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { wheel, driving } from './carry.mjs';
import { mergeRigidParts } from '../../src/assets/humanoid/avatar';

const w = 190, h = 280;
const vec = (x, y, z) => new T.Vector3(x, y, z);
const cols = 4;

async function subject(bytes, first) {
  const { scene: root, animations } = await new GLTFLoader().parseAsync(bytes, '');
  if (first) root.traverse(o => {
    if (!o.isMesh) return;
    if (o.userData.lod === 1 || /^player_(crop|afro|bun|longback|crown|cappeak|brim|sunhat|visorband|visorpeak|bucketbrim|bucket|bandana|bandanaknot|pack|bag|strap)$/.test(o.name)) {
      o.visible = false;
      return;
    }
    const colours = { shirt: 0x0ea5e9, pants: 0x1e293b, shoes: 0xe2e8f0, skin: 0xe2b494, hair: 0x261c15 };
    const colour = colours[o.material.name.split('_').pop()];
    if (colour) o.material.color.setHex(colour);
  });
  if (first) mergeRigidParts(root);
  // A bound cached on the first pose can cull the separate face during a dive.
  root.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });
  const mixer = new T.AnimationMixer(root);
  const ring = new T.Mesh(new T.TorusGeometry(wheel.radius, 0.012, 6, 40), new T.MeshStandardMaterial({ color: 0x25344a }));
  ring.rotation.x = wheel.tip;
  const scene = new T.Scene(), key = new T.DirectionalLight(0xfff5e9, 2.2);
  key.position.set(4, 7, 4);
  scene.add(root, ring, new T.HemisphereLight(0xfffbf2, 0xbccde4, 1.9), key);
  function play(name) {
    mixer.stopAllAction();
    const clip = animations.find(c => c.name === name);
    const action = mixer.clipAction(clip).reset().setLoop(T.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    ring.visible = driving(name) || /^(Film|Board|Exit)/.test(name);
    ring.position.set(0, wheel.y - (name.includes('Low') ? 0.18 : 0), wheel.z);
    return u => {
      action.paused = false;
      action.time = u * clip.duration;
      mixer.update(0);
      scene.updateMatrixWorld(true);
      const bounds = new T.Box3();
      scene.traverseVisible(o => {
        if (!o.isMesh) return;
        if (o.isSkinnedMesh) o.skeleton.update();
        bounds.expandByObject(o, true);
      });
      return bounds;
    };
  }
  return { scene, play, names: animations.map(a => a.name) };
}

export async function prepare(ref, baked) {
  const actors = [await subject(ref, true), await subject(baked, false)];
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w * 2 * cols;
  canvas.height = h + 66;
  const ctx = canvas.getContext('2d');
  window.sheet = name => {
    const seated = driving(name) || /^(Film|Board|Exit|Ride)/.test(name);
    const broad = /^(Swim|Overboard|Fall|Down|GetUp|HaulOut|Step|EnterCar)/.test(name);
    const view = seated ? vec(1, 0.32, 0.74) : broad ? vec(1, 0.35, 0.24) : vec(0.76, 0.17, 1);
    const times = /^(Walk|Run|Escort|Swim|Steer|Tread|Air)/.test(name) ? [0, 0.25, 0.5, 0.75] : [0, 1/3, 2/3, 1];
    const poses = actors.map(a => a.play(name));
    const frames = times.map(u => poses.map(pose => pose(u)));
    let span = 0;
    for (const box of frames.flat()) {
      const size = box.getSize(vec());
      span = Math.max(span, size.y + 0.22 * size.z, (Math.abs(size.x * view.z) + size.z * view.x) / view.length() * h / w);
    }
    span *= 1.13;
    const camera = new T.OrthographicCamera(-span*w/h/2, span*w/h/2, span/2, -span/2, 0.01, 30);
    ctx.fillStyle = '#112339';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 19px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f0f6ff';
    ctx.fillText(name, 16, 19);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#b8d1e3';
    ctx.fillText('PLAYER   /   DOCK WORKER', canvas.width - 226, 19);
    for (const [i, u] of times.entries()) {
      const x = i * 2 * w;
      ctx.fillStyle = i % 2 ? '#cedbe2' : '#e3ecf0';
      ctx.fillRect(x, 38, w * 2, h);
      const center = frames[i][0].clone().union(frames[i][1]).getCenter(vec());
      for (const j of [0, 1]) {
        poses[j](u);
        const target = frames[i][j].getCenter(vec());
        target.y = center.y;
        camera.position.copy(view).multiplyScalar(6).add(target);
        camera.lookAt(target);
        renderer.render(actors[j].scene, camera);
        ctx.drawImage(renderer.domElement, x + j*w, 38);
      }
      ctx.fillStyle = '#cbe4f0';
      ctx.fillText(Math.round(u * 100) + '%', x + w - 16, h + 52);
    }
    if (renderer.getContext().isContextLost()) throw Error('Lost renderer');
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  };
  return actors[0].names;
}
