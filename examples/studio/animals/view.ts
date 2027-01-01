import { orbitKeys } from '../viewKeys';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { studio } from '../designerRenderer';

export async function animalView(host: HTMLElement) {
  const renderer = await studio(),
    canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'Animal preview');
  host.prepend(canvas);
  canvas.dataset.backend = renderer.backend instanceof T.WebGLBackend ? 'webgl' : 'webgpu';
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(30, 1, 0.008, 90);
  const orbit = new OrbitControls(camera, canvas);
  const releaseKeys = orbitKeys(canvas, orbit);
  orbit.enablePan = false;
  orbit.maxPolarAngle = Math.PI * 0.5;
  const floor = new T.Mesh(new T.PlaneGeometry(60, 60), new T.MeshBasicMaterial({ color: 0xd9dedc }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.006;
  const key = new T.DirectionalLight(0xffeddb, 2.55);
  key.position.set(-3, 4, 3);
  const edge = new T.DirectionalLight(0xb9dafe, 1.8);
  edge.position.set(2, 2, -3);
  scene.background = new T.Color(0xe8eceb);
  scene.fog = new T.FogExp2(0xe8eceb, 0.031);
  const sky = new T.HemisphereLight(0xffffff, 0xbdb5a8, 1.78);
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 96;
  const ctx = stamp.getContext('2d')!,
    gradient = ctx.createRadialGradient(48, 48, 1, 48, 48, 48);
  gradient.addColorStop(0, '#392b20a0');
  gradient.addColorStop(1, '#392b2000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 96, 96);
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(stamp), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.004;
  scene.add(floor, key, edge, sky, shadow);
  const loader = new GLTFLoader();
  let model: GLTF | undefined,
    mixer: T.AnimationMixer | undefined,
    raf = 0,
    last = 0,
    radius = 1,
    revision = 0;
  const center = new T.Vector3();
  function aim(angle: number) {
    const dist =
      (radius * (camera.aspect > 1.45 ? 0.84 : 1.05)) /
      Math.sin(Math.atan(Math.tan(Math.PI / 12) * Math.min(camera.aspect, 1)));
    camera.position.set(Math.sin(angle), 0.19, Math.cos(angle)).normalize().multiplyScalar(dist).add(center);
    orbit.target.copy(center);
    orbit.minDistance = radius * 0.64;
    orbit.maxDistance = dist * 2.5;
    orbit.update();
  }
  function resize() {
    const w = Math.max(1, host.clientWidth),
      h = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, Math.min(26, h * 0.11), w, h);
    aim(Math.atan2(camera.position.x - center.x, camera.position.z - center.z) || -1.12);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  function draw(now: number) {
    mixer?.update(Math.min((now - last) / 1000, 0.05));
    last = now;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(draw);
  }
  raf = requestAnimationFrame(draw);
  function release(m?: GLTF) {
    if (!m) return;
    m.scene.removeFromParent();
    m.scene.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose();
        for (const mat of [obj.material].flat()) mat.dispose();
        if (obj instanceof T.SkinnedMesh) obj.skeleton.dispose();
        obj.dispatchEvent({ type: 'dispose' } as never);
      }
    });
  }
  let playing = true;
  function play(name: string) {
    if (!model || !mixer) return;
    mixer.stopAllAction();
    const clip = T.AnimationClip.findByName(model.animations, name);
    if (!clip) throw Error('Missing animal clip ' + name);
    mixer.clipAction(clip).play();
    mixer.update(0);
  }
  return {
    aim,
    play,
    pause(value: boolean) {
      playing = !value;
      if (mixer) mixer.timeScale = playing ? 1 : 0;
    },
    async load(data: ArrayBuffer, reset: boolean) {
      const ticket = ++revision;
      const next = await loader.parseAsync(data, '');
      if (ticket !== revision) {
        release(next);
        return;
      }
      mixer?.stopAllAction();
      release(model);
      model = next;
      scene.add(next.scene);
      mixer = new T.AnimationMixer(next.scene);
      mixer.timeScale = playing ? 1 : 0;
      const box = new T.Box3().setFromObject(next.scene),
        size = box.getSize(new T.Vector3());
      radius = size.length() / 2;
      box.getCenter(center);
      center.y *= 0.9;
      shadow.scale.set(size.x * 2.1, size.z, 1);
      shadow.position.z = center.z;
      if (reset) aim(-0.82);
      play(next.animations[0].name);
      canvas.dataset.ready = String(ticket);
    },
    dispose() {
      revision++;
      cancelAnimationFrame(raf);
      observer.disconnect();
      releaseKeys();
    orbit.dispose();
      mixer?.stopAllAction();
      release(model);
      shadow.material.map?.dispose();
      shadow.material.dispose();
      shadow.geometry.dispose();
      floor.material.dispose();
      floor.geometry.dispose();
      canvas.remove();
      renderer.setPixelRatio(1);
    },
  };
}
