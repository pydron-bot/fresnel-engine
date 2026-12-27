// Follows the pages in an empty project: node follow.mjs <checkout> <engine.tgz> <folder>; writes files, installs, type checks, builds, opens.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [, , root, tgz, dir, only] = process.argv;
const read = (f) => readFileSync(join(root, f), 'utf8');
/** The TypeScript blocks of a page, in order. */
const blocks = (f) => [...read(f).matchAll(/```ts([^\n]*)\n([\s\S]*?)```/g)].map((m) => ({ mark: m[1].trim(), code: m[2] }));
const pages = {};
/** Import lines first, the same name once; `declare` goes, for the preamble supplies it. */
function join_(...parts) {
  const body = [], from = new Map();
  for (const part of parts) {
    let s = part.replace(/^import (type )?\{([^}]*)\} from '([^']+)';[^\n]*\n/gm, (_, type, names, path) => {
      const set = from.get(path) ?? from.set(path, new Set()).get(path);
      for (const n of names.split(',').map((x) => x.trim()).filter(Boolean)) {
        const plain = n.replace(/^type /, ''), t = type || n.startsWith('type ');
        if (t && set.has(plain)) continue;
        if (!t) set.delete('type ' + plain);
        set.add(t ? 'type ' + plain : plain);
      }
      return '';
    });
    s = s.replace(/^import \* as THREE from '([^']+)';[^\n]*\n/gm, () => { from.set('*', new Set(['THREE'])); return ''; });
    s = s.replace(/^declare const [^;]*;[^\n]*\n/gm, '');
    body.push(s);
  }
  const head = [];
  for (const [path, names] of from) head.push(path === '*' ? `import * as THREE from 'three/webgpu';` : `import { ${[...names].join(', ')} } from '${path}';`);
  return head.join('\n') + '\n\n' + body.join('\n');
}
const seen = `\n;(globalThis as any).ready = true;\n`;
const loopOf = (what) => `\nlet n = 0; const run = () => { ${what}; (globalThis as any).frames = ++n; requestAnimationFrame(run); }; run();\n`;

// ---- docs/start/from-three.md, step by step
const ft = blocks('docs/start/from-three.md'), at = (mark) => { const b = ft.find((x) => x.mark.includes(mark)); if (!b) throw Error('no block ' + mark); return b.code; };
const plain = read('examples/from-three/1-plain.ts');
const things = plain.match(/\/\/ #region things\n([\s\S]*?)\/\/ #endregion things/)[1];
const line = read('docs/start/from-three.md').match(/`(new OrbitControls\([^`]*\))`/)[1];
const orbit = `const controls = ${line};\n`, addon = `import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';\n`;
const look = ft.find((b) => b.code.includes("set('lens'")).code, nodes = ft.find((b) => b.code.includes('toNodeMaterial')).code;
const controls = `controls.target.set(0, 1.6, 0);\n`;
pages.three1 = join_(at('2-pipeline.ts#renderer'), at('1-plain.ts#light'), things, orbit, controls, at('2-pipeline.ts#loop'), look, seen);
const begin = at('2-pipeline.ts#renderer').replace('GamePipeline }', 'GamePipeline, GameSky }').replace(/^scene\.background.*\n/m, '');
const knot = things.slice(things.indexOf('const knot'));
pages.three2 = join_(begin, at('3-sky.ts#sky'), knot, orbit, controls, 'const timer = new THREE.Timer();\n', at('3-sky.ts#loop'), nodes, seen);
pages.three3 = join_(begin, `import { EngineLoop, QualityManager } from 'fresnel-engine';\nimport { screenUV, select, vec4 } from 'three/tsl';\n`, at('3-sky.ts#sky'), knot.replace('MeshStandardMaterial', 'MeshStandardNodeMaterial'), orbit, controls, at('4-loop.ts#loop'), at('4-loop.ts#effect'), at('4-loop.ts#end'), '(globalThis as any).end = end;\n', seen);

// ---- a scene of the reader's own, for the pages that say "scene, camera, renderer are your game's own"
const scene = `import * as THREE from 'three/webgpu';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1500);
camera.position.set(8, 7, 26);
camera.lookAt(0, 3, 0);
const pipeline = await GamePipeline.create(scene, camera);
const renderer = pipeline.renderer;
const sky = new GameSky(scene, pipeline, { hour: 15 });
const heightAt = (_x: number, _z: number) => 0;
const dt = 1 / 60, time = 0;
const floor_ = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x55604c }));
floor_.receiveShadow = true;
scene.add(floor_);
void [heightAt, dt, time, renderer];
`;
const guide = (f) => blocks(f).filter((b) => !b.mark.includes('nocheck'));
const unexport = (s) => s.replace(/^export (function|const)/gm, '$1');
pages.unity = join_(scene, guide('docs/start/from-unity-or-godot.md')[0].code, 'sky.update(camera.position, 1);\n', seen);
const w = guide('docs/guides/walls-rays-triggers.md');
pages.walls = join_(scene, ...w.filter((b) => b.mark.includes('file=')).map((b) => b.code), `
const you = { x: 0, z: -5 };
const said: string[] = [];
for (let i = 0; i < 400; i++) { walk(you, 0, 0.05); }
const stopped = you.z;
you.x = 5.5; you.z = 4; notice(you, (id) => { said.push('in ' + id); }, (id) => { said.push('out ' + id); });
you.x = 0; notice(you, (id) => { said.push('in ' + id); }, (id) => { said.push('out ' + id); });
(globalThis as any).told = { stopped, said, reach: reach(-1, 0), shines: shinesOn({ x: 0, z: -4.6 }, Math.PI), door: moveDoor(0.5, true) };
pipeline.render(0.016); sky.update(camera.position, 1);
`, seen);
pages.walls2 = join_(scene, w.find((b) => b.code.includes('CharacterActor')).code, loopOf('hero.update(dt, time, { moveX: 0, moveY: 1, cameraYaw: 0, sprint: false, jump: false }, walls); sky.update(camera.position, dt); pipeline.render(dt)'), seen);
const b = guide('docs/roadmap/buildings.md').map((x) => unexport(x.code));
pages.street = join_(scene, b[0], loopOf('sky.update(camera.position, dt); frame()'), seen);
pages.roll = join_(scene, b[1], '(globalThis as any).told = row.length;\nsky.update(camera.position, 1); pipeline.render(0.016);\n', seen);
pages.village = join_(scene, b[2], loopOf('sky.update(camera.position, dt); frame(); pipeline.render(dt)'), seen);
pages.flocks = join_(scene, `const tier = pipeline.tier, falcon = new THREE.Vector3(10, 60, -140);\ncamera.position.set(0, 30, 20); camera.lookAt(0, 60, -150);\n`, unexport(guide('docs/roadmap/flocks.md')[0].code), 'await ready;\n', loopOf('frame(dt); sky.update(camera.position, dt); pipeline.render(dt)'), seen);
pages.tracks = join_(scene, unexport(guide('docs/roadmap/ground-tracks.md')[0].code), `floor_.material.colorNode = (deform as any).r.mul(fade as any).oneMinus().mul(0.6) as any;\nlet x = 0;\n`, loopOf('roll(x, 0, x + 0.1, 0); x += 0.1; if (x > 12) x = -12; frame(dt, { x: 0, z: 0 }); sky.update(camera.position, dt); pipeline.render(dt)'), seen);
pages.lens = join_(scene, `const tier = pipeline.tier, toSun = new THREE.Vector3(-0.2, 0.15, -1).normalize();\n`, unexport(guide('docs/roadmap/lens-light.md')[0].code), loopOf('sky.update(camera.position, dt); frame(dt, 0.2); pipeline.render(dt)'), seen);
const planetHead = `import * as THREE from 'three/webgpu';
import { gpu } from 'fresnel-engine';
const info = await gpu.createGpuRenderer({ antialias: false, forceWebGL: location.search.includes('webgl') });
const renderer = info.renderer, webgl = !info.isWebGPU, tier = 'phone' as const;
document.body.prepend(renderer.domElement);
renderer.setSize(innerWidth, innerHeight);
const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.05, 1000);
`;
pages.planet = join_(planetHead, unexport(guide('docs/roadmap/planet.md')[0].code).replace('setSize(1440, 900)', 'setSize(innerWidth, innerHeight)'), loopOf('frame(1 / 30)'), seen);
const s = guide('docs/roadmap/scans.md').map((x) => x.code);
pages.scans = join_(`import * as THREE from 'three/webgpu';
import { gpu } from 'fresnel-engine';
const info = await gpu.createGpuRenderer({ antialias: false, forceWebGL: location.search.includes('webgl') });
const renderer = info.renderer;
document.body.prepend(renderer.domElement);
renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.05, 100);
camera.position.set(3, 1.6, 4); camera.lookAt(0, 0.6, 0);
const file = new File([await (await fetch('/garden.spz')).blob()], 'garden.spz');
const car = new THREE.MeshStandardNodeMaterial({ color: 0xaa3322 });
scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 2), new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), car));
`, s[0], unexport(s[1]), `;(globalThis as any).told = { floor: ground.heightAt(0, 0) };\n`, loopOf('frame()'), seen);
pages.fur = join_(scene, `const tier = pipeline.tier, sun = sky.sun, finger = new THREE.Raycaster();
const bone = new THREE.Bone(), shape = new THREE.SphereGeometry(0.6, 48, 32), count = shape.attributes.position.count;
shape.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
shape.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => +(i % 4 === 0)), 4));
const fox = new THREE.SkinnedMesh(shape, new THREE.MeshStandardNodeMaterial({ color: 0x8a5a33 }));
fox.add(bone); fox.bind(new THREE.Skeleton([bone])); fox.position.y = 1; scene.add(fox);
camera.position.set(0, 1.2, 2.4); camera.lookAt(0, 1, 0); finger.setFromCamera(new THREE.Vector2(0, 0), camera);
`, unexport(guide('docs/roadmap/fur.md')[0].code), loopOf('frame(dt); drag(); rain(0.3); sky.update(camera.position, dt); pipeline.render(dt)'), seen);
pages.water = join_(unexport(guide('docs/roadmap/open-water.md')[0].code), 'camera.position.set(0, 3, 24); camera.lookAt(0, 0, -20); scene.background = new THREE.Color(0x9fc4e0);\n', loopOf('frame(1 / 60)'), seen);
pages.marble = join_(scene, `import { EngineLoop } from 'fresnel-engine';\n`, guide('docs/guides/frame.md').find((x) => x.mark.includes('marble.ts')).code, `
const ball = new Marble(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshStandardNodeMaterial({ color: 0xd06a4a })));
scene.add(ball.mesh); ball.draw(0); (globalThis as any).told = ball.mesh.position.x;
new EngineLoop({ onFixedUpdate: (d) => ball.step(d), onRender: (d, a) => { ball.draw(a); sky.update(camera.position, d); pipeline.render(d); } }).start();
`, seen);
pages.readme = join_(blocks('README.md')[0].code, 'camera.position.set(0, 3, 8);\n', seen);
pages.guide = join_(blocks('docs/GUIDE.md').find((x) => x.code.includes('new VehicleActor(scene, heightAt')).code, seen);
if (only) for (const k of Object.keys(pages)) if (!only.split(',').includes(k)) delete pages[k];

mkdirSync(join(dir, 'src'), { recursive: true });
mkdirSync(join(dir, 'vendor'), { recursive: true });
mkdirSync(join(dir, 'public'), { recursive: true });
copyFileSync(tgz, join(dir, 'vendor/fresnel-engine.tgz'));
copyFileSync(join(root, 'examples/features/scans/garden.spz'), join(dir, 'public/garden.spz'));
const put = (f, text) => writeFileSync(join(dir, f), text);
put('package.json', '{ "name": "mine", "private": true, "type": "module" }\n');
for (const [name, code] of Object.entries(pages)) {
  put(`src/${name}.ts`, code + (/^export /m.test(code) ? '' : '\nexport {};\n'));
  put(`${name}.html`, `<!doctype html><meta charset="utf-8"><title>${name}</title><style>body{margin:0}</style><script type="module" src="/src/${name}.ts"></script>`);
}
put('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, noEmit: true, lib: ['ES2022', 'DOM', 'DOM.Iterable'] }, include: ['src'] }));
put('vite.config.ts', `import { defineConfig } from 'vite';\nexport default defineConfig({ build: { target: 'es2022', rollupOptions: { input: ${JSON.stringify(Object.keys(pages).map((n) => n + '.html'))} } } });\n`);
const run = (cmd, ...args) => { console.log('$', cmd, ...args); execFileSync(cmd, args, { cwd: dir, stdio: 'inherit' }); };
run('npm', 'install', './vendor/fresnel-engine.tgz', 'three@0.186.1');
run('npm', 'install', '-D', '@types/three@0.186.0', 'vite@6.4.6', 'typescript@5.9.3');
let bad = 0;
try { run('npx', 'tsc'); console.log('TYPES ok'); } catch { bad++; console.log('TYPES FAILED'); }
run('npx', 'vite', 'build');
console.log('BUILD ok');
process.exit(bad);
