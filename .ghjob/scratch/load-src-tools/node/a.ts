import * as THREE from 'three/webgpu';
import { color, positionWorld, sin, vec4 } from 'three/tsl';
import { compileNodeMaterial } from '/tmp/scratch/load-source/tests/fixtures/nodeShaders';
import { installStableShaderCode } from '/tmp/scratch/load-source/src/webgpu/core/stableShaders';
installStableShaderCode();
const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera();
const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; scene.add(sun, new THREE.HemisphereLight());
const mk = () => { const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.5, clearcoat: 1 }); m.colorNode = vec4(color(0x8899aa).mul(sin(positionWorld.x).mul(0.5).add(0.5)), 1); return m; };
const im = (n: number, m: THREE.Material) => { const o = new THREE.InstancedMesh(new THREE.BoxGeometry(), m, n); o.receiveShadow = true; return o; };
const strip = (s: string) => s.replace(/NodeBuffer_\d+/g, 'NB');
for (const backend of ['wgsl', 'glsl'] as const) {
  const t: number[] = [];
  const go = (o: THREE.Object3D) => { const a = performance.now(); const r = compileNodeMaterial(o, scene, cam, backend); t.push(performance.now() - a); return strip(r.vertex + r.fragment); };
  const m = mk();
  for (let i = 0; i < 6; i++) go(im(10 + i, m));
  const a = go(im(10, m)), b = go(im(20, m)), c = go(im(10, mk())), a2 = go(im(10, m));
  console.log(backend, 'chars', a.length, 'same mesh count', a === a2, 'another count', a === b, 'another material of the same recipe', a === c, 'ms', t.map((x) => x.toFixed(1)).join(' '));
}
