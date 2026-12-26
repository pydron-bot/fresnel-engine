import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BREAKS, StreetPieces } from '/home/runner/work/fresnel-engine/fresnel-engine/examples/curbside-city/ownPieces';
import { CollisionWorld } from '/home/runner/work/fresnel-engine/fresnel-engine/src/physics/collision';
import { PropInstancer } from '/home/runner/work/fresnel-engine/fresnel-engine/src/world/propInstancer';
const tier = process.argv[2] as any, frames = Number(process.argv[3] ?? 60), quiet = process.argv[4];
(globalThis as any).self = globalThis;
const kinds = Object.keys(BREAKS), list = kinds.flatMap((kind, i) => [0,1,2,3,4,5].map(j => ({ kind, x: i * 3 + j*8, z: 5, heading: i * 0.8 })));
const bytes = readFileSync('/home/runner/work/fresnel-engine/fresnel-engine/examples/public/assets/curbside/props.glb'), loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
// textures cannot be decoded in node: drop them
const parser = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
GLTFLoader.prototype.loadAsync = async () => ({ scene: parser.scene } as never);
const props = new PropInstancer(new THREE.Scene(), list as never, new CollisionWorld());
await props.upgradeFromGlb('props.glb');
const own = new StreetPieces(new THREE.Scene(), tier, () => 0);
// loading
const g = own.prepare(props); let total = 0, longest = 0, steps = 0;
for (;;) { const t = performance.now(), r = g.next(), d = performance.now() - t; total += d; longest = Math.max(longest, d); steps++; if (r.done) break; }
const models = [...(own as any).kinds].map(([k, b]: any) => k + ' ' + b.models.map((m: any) => m.how + ' ' + m.pieces.length + 'p ' + m.inside.length + 't').join(', '));
if (!quiet) console.log(tier, 'prepare', total.toFixed(1), 'ms, longest step', longest.toFixed(1), 'in', steps, '|', models.join(' | '));
if (process.env.WARM) { const t = performance.now(); for (const b of (own as any).kinds.values()) for (const m of b.models) { own.pieces.add(m, new THREE.Matrix4()); for (let i = 0; i < 20; i++) own.pieces.update(1/60); } own.pieces.clear(); console.log('warm-up while loading', (performance.now() - t).toFixed(1), 'ms'); }
const out: any = { add: [], first3: [], all: [], idle: [] };
const view = new THREE.Vector3(8, 1, 0);
const max = own.pieces.limits.objects;
let id = 0; const heap0 = process.memoryUsage().heapUsed;
for (let r = 0; r < 3; r++) {
  for (let k = 0; k < max; k++) {
    const i = (id++ ) % list.length, p = list[i], t = performance.now();
    own.hit(props, i, p.kind, { x: p.x - 1, z: p.z - 1, vx: 5, vz: 18 });
    out.add.push(performance.now() - t);
    const u = performance.now(); own.pieces.update(1 / frames, view); out.first3.push(performance.now() - u);
  }
  for (let f = 0; f < frames * 5; f++) { const t = performance.now(); own.pieces.update(1 / frames, view); out.all.push(performance.now() - t); }
}
const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(2);
console.log(tier, frames + ' fps', 'objects', max, '| first hit (cold)', out.add[0].toFixed(2), 'second', out.add[1].toFixed(2), 'later', q(out.add.slice(max), .5), '| first update', out.first3[0].toFixed(2), '| update p50', q(out.all, .5), 'p99', q(out.all, .99), 'max', q(out.all, 1), '| bytes: verts', own.pieces.mesh.geometry.attributes.position.array.length / 3, 'KB in all', (Object.values(own.pieces.mesh.geometry.attributes).reduce((a: number, x: any) => a + x.array.byteLength, 0) / 1024).toFixed(0), 'one hit uploads KB', (own.pieces.limits.triangles * 3 * 40 / 1024).toFixed(0));
if ((globalThis as any).gc) {
  // garbage per frame while they fall
  const p = list[0]; own.pieces.clear(); let bytes = 0, n = 0;
  for (let r = 0; r < 12; r++) { for (let k = 0; k < max; k++) own.hit(props, k, list[k].kind, { x: list[k].x - 1, z: 4, vx: 5, vz: 18 }); (globalThis as any).gc(); const a = process.memoryUsage().heapUsed; for (let f = 0; f < 40; f++, n++) own.pieces.update(1 / 60, view); bytes += process.memoryUsage().heapUsed - a; own.pieces.clear(); }
  let hb = 0; for (let r = 0; r < 20; r++) { (globalThis as any).gc(); const a = process.memoryUsage().heapUsed; own.hit(props, 0, 'bench', { x: 0, z: 4, vx: 5, vz: 18 }); hb += process.memoryUsage().heapUsed - a; }
  console.log(tier, 'garbage per falling frame', (bytes / n / 1024).toFixed(1), 'KB; per hit', (hb / 20 / 1024).toFixed(0), 'KB');
}
