import * as THREE from 'three/webgpu';
import { gpu, backendFromUrl } from '../../../src/index';
import { emptyCloud } from '../../../src/experimental/splats/cloud';
import { Splats, forDisplay } from '../../../src/experimental/splats/splats';
const q = new URLSearchParams(location.search), W = innerWidth, H = innerHeight;
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl' }), r = info.renderer;
r.setSize(W, H); r.outputColorSpace = THREE.LinearSRGBColorSpace; document.body.append(r.domElement);
const n = Number(q.get('n') ?? 40000), c = emptyCloud(n, 1);
for (let i = 0; i < n; i++) {
  if (i < n / 2) { // floor
    const a = Math.random() * 6 - 3, b = Math.random() * 6 - 3;
    c.position.set([a, 0, b], i * 3); c.scale.set([0.03, 0.002, 0.03], i * 3);
    const k = (Math.floor(a * 2) + Math.floor(b * 2)) & 1; c.color.set(k ? [220, 210, 190, 250] : [70, 90, 60, 250], i * 4);
  } else { // ball, discs facing out
    const v = new THREE.Vector3().randomDirection(), Q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    c.position.set([v.x, v.y + 1, v.z], i * 3); c.scale.set([0.03, 0.03, 0.003], i * 3); c.rotation.set(Q.toArray(), i * 4);
    const l = 100 + 100 * Math.max(0, v.x * 0.6 + v.y * 0.7); c.color.set([l, l * 0.8, l * 0.6, 250], i * 4);
    c.sh.set([0, 0, 0, 0, 0, 0, -60, 0, 60], i * 9); // bluer from one side
  }
}
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, W / H, 0.05, 100);
cam.position.set(0, 2.2, 4.6); cam.lookAt(0, 0.8, 0); cam.updateMatrixWorld();
const s = new Splats(c, { worker: false });
s.pixels.value.set(W, H); s.reveal.value = Number(q.get('reveal') ?? 1);
s.lamps[0].position.set(1.4, 0.5, 1.4); s.lamps[0].color.set(1.5, 0.7, 0.2); s.lamps[0].reach = 3;
const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3, 0.6), forDisplay(new THREE.MeshStandardNodeMaterial({ color: 0x3060c0 }))); box.position.set(1.1, 0.3, 0.3);
scene.add(s.mesh, box, new THREE.HemisphereLight(0xffffff, 0x444444, 3));
s.update(cam);
await r.compileAsync(scene, cam);
r.render(scene, cam); r.render(scene, cam);
(window as any).done = info.backendName;
