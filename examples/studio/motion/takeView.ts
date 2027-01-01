import { orbitKeys } from '../viewKeys';
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  GridHelper,
  HemisphereLight,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { AnimPose } from '../../../src/animation';
import { person } from './actor';
import { skeleton, walkingGraph } from './document';
import { handCheck } from './handCheck';

/** One rig for both the displayed pose and the incremental hand scan. */
export function takeView(host: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const canvas = renderer.domElement;
  host.append(canvas);
  canvas.setAttribute('aria-label', 'Joint preview. Drag to orbit or pinch to zoom.');
  const camera = new PerspectiveCamera(37, 1, 0.02, 65);
  const controls = new OrbitControls(camera, canvas);
  orbitKeys(canvas, controls);
  controls.minDistance = 0.65;
  controls.maxDistance = 12;
  const key = new DirectionalLight(0xffecd8, 2.6);
  key.position.set(3, 4, 4);
  const rim = new DirectionalLight(0x87ddff, 2.9);
  rim.position.set(-2, 3, -4);
  const floor = new GridHelper(24, 48, 0x64929d, 0x324555);
  const actor = person(walkingGraph());
  const binds = skeleton.bind(actor.model);
  const scan = handCheck(actor.skin);
  const red = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      color: 0xff1122,
      size: 6,
      sizeAttenuation: false,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    }),
  );
  red.frustumCulled = false;
  red.renderOrder = 10;
  const scene = new Scene();
  scene.background = new Color(0x142333);
  scene.add(floor, key, rim, new HemisphereLight(0xe0faff, 0x9992a4, 1.65), actor.model, red);
  let current: AnimPose | undefined;
  const pose = (p: AnimPose) => {
    skeleton.write(p, binds);
    actor.model.updateMatrixWorld(true);
  };
  // Track horizontal travel without changing an orbit or a zoom chosen by the visitor.
  let previous: Vector3 | undefined;
  const pelvis = () => binds[skeleton.indexOf('hips')]!.getWorldPosition(new Vector3()).setY(0.85);
  const draw = () => {
    if (!current || !host.clientWidth || !host.clientHeight) return;
    pose(current);
    renderer.render(scene, camera);
  };
  controls.addEventListener('change', draw);
  const observer = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    draw();
  });
  observer.observe(host);
  const marker = new Float32BufferAttribute(
    new Float32Array(actor.skin.reduce((sum, m) => sum + m.geometry.getAttribute('position').count, 0) * 3),
    3,
  );
  red.geometry.setAttribute('position', marker);
  return {
    frame(p: AnimPose) {
      pose(p);
      previous = pelvis();
      controls.target.copy(previous);
      camera.position.copy(controls.target).add(new Vector3(1.4, 0.52, 2.8));
      controls.update();
    },
    check(p: AnimPose) {
      pose(p);
      return scan().length > 0;
    },
    show(p: AnimPose) {
      current = p;
      pose(p);
      const center = pelvis();
      if (previous) {
        const delta = center.clone().sub(previous);
        controls.target.add(delta);
        camera.position.add(delta);
      }
      previous = center;
      const hits = scan();
      hits.forEach(({ p }, i) => marker.setXYZ(i, p.x, p.y, p.z));
      marker.needsUpdate = true;
      red.geometry.setDrawRange(0, hits.length);
      draw();
      return [...new Set(hits.map((h) => h.side))];
    },
    dispose() {
      observer.disconnect();
      controls.dispose();
      actor.dispose();
      red.geometry.dispose();
      red.material.dispose();
      floor.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
