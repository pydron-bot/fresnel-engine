import * as THREE from 'three/webgpu';
import { pass, mrt, output, velocity, renderOutput } from 'three/tsl';
import { installStableShaderCode } from '@w/src/webgpu/core/stableShaders';
import { shareInstanceBuilds, twinDifferences } from '@w/src/webgpu/core/instanceTwins';
import { linkLate } from '@w/src/webgpu/core/lateLinks';
const q = new URLSearchParams(location.search);
const ours = q.get('ours') === '1', gl = q.get('gl') === '1', vel = q.get('vel') === '1';
const log: any = {}; const errors: string[] = [];
const live = { made: 0, freed: 0 };
const P = WebGL2RenderingContext.prototype as any; const cb = P.createBuffer, db = P.deleteBuffer; const alive = new Set();
P.createBuffer = function () { const b = cb.call(this); alive.add(b); return b; }; P.deleteBuffer = function (b: any) { alive.delete(b); return db.call(this, b); };
async function main() {
  const r = new THREE.WebGPURenderer({ forceWebGL: gl, antialias: false });
  r.setSize(96, 96); document.body.append(r.domElement); r.shadowMap.enabled = true;
  await r.init();
  let saved = () => 0;
  if (ours) { installStableShaderCode(); saved = shareInstanceBuilds(r); }
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100); camera.position.set(0, 0, 12);
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(3, 4, 6); sun.castShadow = true; scene.add(sun, new THREE.AmbientLight(0xffffff, 0.5));
  const rt = new THREE.RenderTarget(96, 96);
  const post = vel ? new THREE.RenderPipeline(r) : null as any; let view: any;
  if (vel) { const p = pass(scene, camera); p.setMRT(mrt({ output, velocity })); view = p; post.outputNode = p.getTextureNode('output').add((p.getTextureNode('velocity') as any).abs().mul(4)); post.outputColorTransform = false; }
  const draw = () => { r.setRenderTarget(rt); if (vel) post.render(); else r.render(scene, camera); r.setRenderTarget(null); };
  const tick = () => (r as any)._nodes.nodeFrame.update();
  const frame = () => { tick(); draw(); };
  const shot = async () => { const a = await r.readRenderTargetPixelsAsync(rt, 0, 0, 96, 96) as Uint8Array; let h = 0, s = 0; for (let i = 0; i < a.length; i++) { h = (h * 31 + a[i]) | 0; if (i % 4 < 3) s += a[i]; } return `${h} ${s}`; };
  const geo = new THREE.BoxGeometry(); const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff });
  const place = (m: any, x: number, y = 0) => { for (let i = 0; i < m.instanceMatrix.count; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x + (i % 3) * 1.2, y + Math.floor(i / 3) * 1.2, 0)); m.instanceMatrix.needsUpdate = true; };
  const make = (n: number, x: number, y = 0, g: any = geo, c?: number, dyn = false) => { const m = new THREE.InstancedMesh(g, mat, n); if (dyn) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); place(m, x, y); if (c !== undefined) for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color(c)); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; };
  const test = async (name: string, f: () => any) => { try { const v = await f(); log[name] = v; } catch (e: any) { log[name] = 'THROWN ' + e.message; } };
  const a = make(3, -4, 2, geo, 0xff0000), b = make(6, 0, 1, geo, 0x00ff00), d = make(4, -4, -3, geo, 0x3355ff, true);
  await test('basic', async () => { frame(); frame(); return shot(); });
  await test('move', async () => { place(b, 0.5, 0.5); place(d, -3.5, -3); frame(); const s = await shot(); frame(); return s + ' | ' + await shot(); });
  await test('move twice in one tick', async () => { place(b, 0, -1); tick(); draw(); place(b, 1, 1); place(a, -4, 1); draw(); return shot(); });
  await test('colour change', async () => { frame(); b.setColorAt(1, new THREE.Color(0xffffff)); b.instanceColor!.needsUpdate = true; frame(); return shot(); });
  await test('range change', async () => { b.setMatrixAt(2, new THREE.Matrix4().makeTranslation(-2, 0, 1)); b.instanceMatrix.addUpdateRange(32, 16); b.instanceMatrix.needsUpdate = true; frame(); frame(); return shot(); });
  await test('geometry swapped, old one disposed', async () => { const g = new THREE.SphereGeometry(0.6), h = new THREE.BoxGeometry(0.8, 0.8, 0.8); const m = make(4, -1, -3.5, g, 0xffff00); frame(); m.geometry = h; g.dispose(); frame(); frame(); const s = await shot(); scene.remove(m); m.dispose(); return s; });
  await test('geometry disposed in use', async () => { const g = new THREE.SphereGeometry(0.6); const m = make(4, -1, -3.5, g, 0xffff00); const n = make(5, 2, -3.5, g, 0x00ffff); frame(); g.dispose(); frame(); frame(); const s = await shot(); for (const o of [m, n]) { scene.remove(o); o.dispose(); } return s; });
  await test('first mesh disposed', async () => { scene.remove(a); a.dispose(); const e = make(5, -4, 2, geo, 0xff00ff); frame(); frame(); return shot(); });
  await test('came and went', async () => { frame(); const before = alive.size; for (let i = 0; i < 20; i++) { const m = make(5, 2, -4, geo, 0xffffff); frame(); scene.remove(m); m.dispose(); } frame(); return `buffers kept ${alive.size - before}`; });
  await test('after that', async () => { frame(); frame(); return shot(); });
  await test('bigger matrices', async () => { b.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(9 * 16), 16) as any; b.count = 6; place(b, 0, 0); (b as any).dispose(); frame(); frame(); return shot(); });
  log.saved = saved(); log.errors = errors;
  (window as any).result = log;
}
const ce = console.error, cw = console.warn; console.error = (...x: any[]) => { errors.push(x.join(' ').slice(0, 300)); ce(...x); }; console.warn = (...x: any[]) => { errors.push('W ' + x.join(' ').slice(0, 200)); cw(...x); };
main().catch((e) => { (window as any).result = { ...log, failed: String(e.stack), errors }; });
