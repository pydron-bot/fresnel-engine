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

/** Read the per-mesh extension through the engine, then resolve the
 * corresponding materials too. modelLevels itself returns geometry only. */
async function switches(gltf) {
  const mid = await modelLevels(gltf);
  const parser = gltf.parser;
  const { node } = parser.json.extras.latheCard;
  const card = await parser.getDependency('node', node);
  const parts = [];
  gltf.scene.traverse(o => {
    const id = parser.associations.get(o)?.nodes;
    const target = parser.json.nodes[id]?.extensions?.MSFT_lod?.ids[0];
    if (target !== undefined) parts.push(target);
  });
  const materials = [];
  for (const id of parts) {
    const low = await parser.getDependency('mesh', parser.json.nodes[id].mesh);
    low.traverse(m => { if (m.isMesh) materials.push(m.material); });
  }
  if (mid.length !== materials.length || !mid.length) throw Error('Incomplete phone stage');
  const original = mid.map(({ mesh }) => mesh.material);
  const map = card.material.map;
  return { card, set(level, yaw, step) {
    gltf.scene.visible = level !== 2;
    card.visible = level === 2;
    if (card.visible) {
      card.rotation.y = yaw;
      const col = (Math.round(yaw / turn) % angles + angles) % angles;
      const row = step === null ? 0 : step < .25 || step >= .75 ? 1 : 2;
      map.offset.set(col / angles, row / 3);
    } else {
      for (const [i, { mesh, levels }] of mid.entries()) {
        mesh.geometry = levels[level];
        mesh.material = level ? materials[i] : original[i];
      }
    }
  } };
}

export async function compare(bytes) {
  const { gltf, pose, scene, renderer } = await setup(bytes);
  const { card, set } = await switches(gltf);
  scene.add(card);
  const frame = document.createElement('canvas'), w = 408, h = 290, top = 42;
  frame.width = w * 3;
  frame.height = top + h * 3;
  renderer.setSize(w, h);
  const ctx = frame.getContext('2d');
  const wide = card.geometry.attributes.position.getX(1) > 1.45;
  const camera = new T.PerspectiveCamera(wide ? 78 : 57, w / h, .01, 100);
  const yaw = Math.PI / 4;
  const frames = [];
  const moving = gltf.animations.some(c => /^walk(_loop)?$/i.test(c.name));
  for (let tick = -1; tick < (moving ? 12 : 0); tick++) {
    const step = tick < 0 ? null : tick / 12;
    pose(step);
    ctx.fillStyle = '#102330';
    ctx.fillRect(0, 0, frame.width, frame.height);
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    for (const [col, label] of ['Original', 'Phone', 'Card'].entries()) {
      const x = col * w;
      ctx.fillStyle = '#f7fbff';
      ctx.fillText(label, x + w / 2, 27);
      set(col, yaw, step);
      for (const [row, distance] of [2, 8, 25].entries()) {
        const y = row * h + top;
        camera.position.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(distance).add(card.position);
        camera.lookAt(card.position);
        renderer.render(scene, camera);
        ctx.fillStyle = '#cbd5d9';
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
        ctx.drawImage(renderer.domElement, x, y);
        ctx.fillStyle = '#102330';
        ctx.fillText(distance + ' m', x + 36, y + 28);
      }
    }
    frames.push(frame.toDataURL().split(',')[1]);
  }
  renderer.dispose();
  return frames;
}
