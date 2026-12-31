import * as T from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const parse = (data) => new GLTFLoader().parseAsync(data, '');
const free = (g) =>
  g.scene.traverse((n) => {
    if (n.isMesh) {
      n.geometry.dispose();
      n.skeleton?.dispose();
      n.material.dispose();
      n.dispatchEvent({ type: 'dispose' });
    }
  });
window.bench = async (url) => {
  const t = performance.now();
  const data = await (await fetch(url, { cache: 'no-store' })).arrayBuffer();
  const start = performance.now(),
    g = await parse(data),
    end = performance.now();
  free(g);
  return { total: end - t, parse: end - start };
};
let renderer, target;
window.init = async (webgl) => {
  renderer = new T.WebGPURenderer({ forceWebGL: webgl, antialias: false });
  await renderer.init();
  const gpu = !!renderer.backend.isWebGPUBackend;
  if (gpu === webgl) throw Error('Backend unavailable');
  target = new T.RenderTarget(512, 512, { type: T.UnsignedByteType });
  renderer.setRenderTarget(target);
};
window.compare = async (path) => {
  const pair = await Promise.all(
    ['source', 'rounded'].map(async (dir) =>
      parse(await (await fetch('/' + dir + '/' + path)).arrayBuffer()),
    ),
  );
  const setup = (g) => {
    const scene = new T.Scene();
    scene.background = new T.Color('#5579aa');
    scene.add(new T.HemisphereLight(0xffffff, 0xc1c1c1, 1.6), g.scene);
    const key = new T.DirectionalLight(0xfff0d6, 2.5);
    key.position.set(3, 6, 4);
    scene.add(key);
    scene.updateMatrixWorld(true);
    const meshes = [],
      nodes = [];
    g.scene.traverse((n) => {
      nodes.push([n.name, n.type, n.position.toArray(), n.quaternion.toArray(), n.scale.toArray()]);
      if (n.isMesh) {
        n.frustumCulled = false;
        meshes.push(n);
      }
    });
    return {
      scene,
      meshes,
      signature: JSON.stringify({
        nodes,
        clips: g.animations.map((c) => [c.name, c.duration, c.tracks.length]),
      }),
    };
  };
  const [a, b] = pair.map(setup);
  // The vehicle library stacks its 25 roots at the origin. Look at one vehicle at a time.
  if (path.endsWith('coachwork.glb'))
    for (const g of pair) {
      for (const child of g.scene.children) child.visible = child.name === 'rv';
    }
  if (a.signature !== b.signature || a.meshes.length !== b.meshes.length) throw Error('Structure changed');
  let largest = 0,
    n = 0,
    maxError = 0;
  for (let i = 0; i < a.meshes.length; i++) {
    const first = a.meshes[i].geometry,
      second = b.meshes[i].geometry;
    const vertices = first.attributes.position.count;
    if (vertices > n) {
      n = vertices;
      largest = i;
    }
    for (const k of [...Object.keys(first.attributes), 'index']) {
      const x = k === 'index' ? first.index : first.attributes[k],
        y = k === 'index' ? second.index : second.attributes[k];
      if (!x && !y) continue;
      if (x?.count !== y?.count || x?.itemSize !== y?.itemSize) throw Error('Count mismatch ' + k);
      for (let j = 0; j < x.count; j++)
        for (let c = 0; c < x.itemSize; c++) {
          const diff = Math.abs(x.getComponent(j, c) - y.getComponent(j, c));
          if (
            !Number.isFinite(diff) ||
            (!['position', 'normal', 'uv', 'tangent', 'uv1', 'uv2'].includes(k) && diff !== 0)
          )
            throw Error('Unexpected change to ' + k);
          if (k === 'position') maxError = Math.max(maxError, diff);
        }
    }
  }
  const cam = new T.PerspectiveCamera(36, 1, 0.001, 100000);
  let worst = 0,
    changed = 0;
  for (const close of [false, true]) {
    const box = new T.Box3().setFromObject(close ? a.meshes[largest] : pair[0].scene, true);
    const center = box.getCenter(new T.Vector3()),
      radius = box.getSize(new T.Vector3()).length() / 2;
    cam.position
      .copy(center)
      .addScaledVector(new T.Vector3(close ? -0.54 : 1, 0.5, 1.4).normalize(), radius * (close ? 2.25 : 3.3));
    cam.lookAt(center);
    const render = async ({ scene, meshes }) => {
      if (close) {
        // A body panel may have mesh ancestors. Hiding those hides the part too.
        scene.attach(meshes[largest]);
        meshes.forEach((m, i) => {
          m.visible = i === largest;
        });
      }
      renderer.render(scene, cam);
      const out = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 512, 512);
      if (!out.some((v, i) => i % 4 !== 3 && Math.abs(v - out[i % 4]) > 18))
        throw Error('Empty view ' + path + ' close=' + close + ' ' + meshes[largest].name + ' ' + radius);
      return out;
    };
    const x = await render(a),
      y = await render(b);
    let sum = 0,
      bad = 0;
    for (let i = 0; i < x.length; i += 4) {
      let max = 0;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(x[i + c] - y[i + c]);
        sum += d;
        max = Math.max(max, d);
      }
      if (max > 12) bad++;
    }
    worst = Math.max(worst, sum / (512 * 512 * 3));
    changed = Math.max(changed, bad / (512 * 512));
  }
  pair.forEach(free);
  return { worst, changed, maxError };
};
