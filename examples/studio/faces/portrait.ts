import * as T from 'three/webgpu';
import { LivelyFaces, type LivelyFace } from '../../../src/assets/livelyFaces';
import { createGpuRenderer, releaseGpuRenderer } from '../../../src/webgpu/core/renderer';

export async function portrait(stage: HTMLElement, face: LivelyFace, status: HTMLElement) {
  const fatal = (msg: string) => {
    status.textContent = msg;
    status.dataset.failed = 'true';
  };
  const info = await createGpuRenderer({
    forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
    trackTimestamp: false,
    antialias: true,
    onFatal: fatal,
  });
  const { renderer } = info;
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 1.34;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(28, 1, 0.05, 3);
  scene.background = new T.Color(0x33465e);
  const faces = new LivelyFaces(1, 'standard');
  faces.add(face);
  scene.add(faces.mesh);
  const light = (color: number, power: number, x: number, y: number, z: number) => {
    const lamp = new T.DirectionalLight(color, power);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  };
  light(0xffe0bd, 2.5, -3, 3.6, 4);
  light(0xabe0ff, 1.3, 3, 1, 3);
  light(0xffd5a6, 3.2, 2, 2, -3);
  scene.add(new T.HemisphereLight(0xfffaff, 0xa9b9ca, 1.2));
  const pieces: T.Mesh<T.BufferGeometry, T.MeshStandardNodeMaterial>[] = [];
  function part(width: number, height: number, depth: number, y: number, z: number, color: number) {
    const mesh = new T.Mesh(
      new T.SphereGeometry(1, 48, 32),
      new T.MeshStandardNodeMaterial({ color, roughness: 0.82 }),
    );
    mesh.scale.set(width, height, depth);
    mesh.position.set(0, y, z);
    scene.add(mesh);
    pieces.push(mesh);
  }
  part(0.053, 0.1, 0.05, -0.125, -0.018, 0xb47152);
  part(0.21, 0.089, 0.115, -0.253, -0.026, 0x286577);
  part(0.078, 0.058, 0.073, -0.184, -0.018, 0x174257);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '3D face preview');
  stage.append(canvas);
  const render = () => {
    if (!status.dataset.failed) {
      faces.update();
      renderer.render(scene, camera);
    }
  };
  const resize = () => {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    camera.position.set(0.032, 0.008, Math.max(0.735, 0.48 / camera.aspect));
    camera.lookAt(0, -0.027, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  if (!status.dataset.failed) status.textContent = info.backendName;
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return;
    observer.disconnect();
    faces.dispose();
    for (const obj of pieces) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    releaseGpuRenderer(renderer);
  });
  return render;
}
