import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { roomFloor, windowLight } from '../../room-study/shell';
import { interior } from '../../room-study/interior';
import { roomPlan } from '../towns/room';
import type { House } from '../towns/plan';
import { studio } from '../designerRenderer';

/** One furnished room on demand. Share the viewer across visits and free the room on exit. */
export async function visit(h: House) {
  if (!h.room) return;
  const renderer = await studio();
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(70, 1, 0.035, 140);
  const small = matchMedia('(pointer:coarse)').matches;
  const plan = roomPlan(h.room);
  const furniture = interior(plan, small, 'town', h.room.style);
  const floor = roomFloor();
  floor.paint(plan);
  scene.background = new T.Color(0x9cd3ef);
  scene.add(furniture.group, floor.surface, new T.HemisphereLight(0xfff4e1, 0xe8d1ca, 1.9));
  const sun = new T.DirectionalLight(0xfff1d7, 1.5);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  windowLight(scene);
  const dialog = document.createElement('dialog');
  dialog.id = 'game-room';
  dialog.style.cssText =
    'background:#0c1b23;color:white;padding:0;border:none;border-radius:16px;width:94vw;height:90dvh;max-width:960px;overflow:hidden;margin:auto;pointer-events:auto';
  const back = document.createElement('button');
  back.style.cssText =
    'position:absolute;left:12px;top:12px;min-height:46px;border:1px solid #78bbaa;background:#102832;color:white;padding:10px 18px;border-radius:15px;font:600 16px system-ui';
  back.textContent = 'Back · ' + (h.sign || h.id);
  back.onclick = () => dialog.close();
  dialog.append(renderer.domElement, back);
  document.body.append(dialog);
  dialog.showModal();
  const controls = new OrbitControls(camera, renderer.domElement);
  camera.position.set(plan.entry.x, 1.56, -0.56);
  controls.target.set(plan.width / 2, 1.25, -plan.rooms[0].bounds.d * 0.55);
  controls.maxPolarAngle = Math.PI * 0.85;
  controls.enablePan = false;
  controls.minDistance = 0.5;
  controls.maxDistance = plan.width;
  const min = new T.Vector3(0.24, 0.55, -plan.rooms[0].bounds.d + 0.24);
  const max = new T.Vector3(plan.width - 0.24, plan.height - 0.2, -0.24);
  controls.update();
  const draw = () => {
    camera.position.clamp(min, max);
    camera.lookAt(controls.target);
    renderer.render(scene, camera);
  };
  const resize = () => {
    if (!dialog.open) return;
    const w = dialog.clientWidth,
      h = dialog.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.25 : 2));
    renderer.setSize(w, h);
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(dialog);
  controls.addEventListener('change', draw);
  try {
    resize();
    await new Promise<void>((resolve) => (dialog.onclose = () => resolve()));
  } finally {
    observer.disconnect();
    controls.dispose();
    scene.environment?.dispose();
    floor.surface.material.map?.dispose();
    floor.surface.material.dispose();
    floor.surface.geometry.dispose();
    furniture.dispose();
    sun.dispose();
    dialog.remove();
  }
}
