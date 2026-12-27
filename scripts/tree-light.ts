import * as T from 'three/webgpu';
import { DesignedTree } from '../src/experimental/trees/grow';
import { grove, treeMaps } from '../src/experimental/trees/grove';

/** Runs in the page. How bright the distant picture of a tree is beside its far mesh, where one gives way to the
 * other: 12% of the picture high, the mean of eight sides, for three suns. */
type Species = 'coconut_palm' | 'lombardy_poplar' | 'fan_palm' | 'date_palm';
export async function pictureLight(preset: Species, tier: 'phone' | 'high') {
  return (await compareLight(preset, tier)).ratios;
}
export async function compareLight(preset: Species, tier: 'phone' | 'high', pitch?: number) {
  const [width, height] = [260, 520],
    sky = [180, 213, 231];
  // Smooth edges would mix thin fronds with the sky.
  const renderer = new T.WebGPURenderer({ forceWebGL: true, antialias: false });
  await renderer.init();
  renderer.setSize(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const read = canvas.getContext('2d', { willReadFrequently: true })!;
  const maps = treeMaps(tier === 'high'),
    tree = DesignedTree.build({ preset }, tier),
    trees = grove([{ tree, plants: [{ x: 0, y: 0, z: 0, yaw: 0.2, scale: 1 }] }], maps);
  const scene = new T.Scene(),
    sun = new T.DirectionalLight(0xfff2d8, 2.4),
    camera = new T.PerspectiveCamera(65, width / height, 0.04, 4000);
  scene.background = new T.Color(`rgb(${sky})`);
  scene.add(sun, new T.HemisphereLight(0xecf6ff, 0x90898d, 1.65), trees.group);
  const away = Math.sqrt((tree.shape.height / 0.24 / Math.tan((65 * Math.PI) / 360)) ** 2 - 1.65 ** 2);
  const start = performance.now();
  await trees.warm(renderer, scene, camera);
  const warmMs = Math.round(performance.now() - start);
  const areas = [0, 0],
    source = pitch === undefined ? 2 : 0;
  const mid = tree.shape.height / 2;
  const strip = document.createElement('canvas');
  strip.width = 8 * 80;
  strip.height = 160;
  const ctx = strip.getContext('2d')!;
  const ratios = [];
  // Beside, behind and in front, as seen from the camera.
  for (const [x, y, z] of [
    [4, 8, 3],
    [-5, 4, -4],
    [1, 3, 7],
  ]) {
    // prettier-ignore
    const light = [0, 0];
    for (let turn = 0; turn < 8; turn++) {
      const a = (turn * Math.PI) / 4,
        [c, s] = [Math.cos(a), Math.sin(a)];
      camera.position.set(s * away, 1.65, c * away);
      if (pitch !== undefined)
        camera.position.set(s * away * Math.cos(pitch), mid + away * Math.sin(pitch), c * away * Math.cos(pitch));
      camera.lookAt(0, pitch === undefined ? 1.65 : mid, 0);
      camera.updateMatrixWorld();
      sun.position.set(x * c + z * s, y, z * c - x * s);
      for (const level of [source, 3] as const) {
        for (let i = 0; i < 2; i++) trees.update(camera, 5, 0, 1, level);
        renderer.render(scene, camera);
        read.drawImage(renderer.domElement, 0, 0);
        const { data } = read.getImageData(0, 0, width, height);
        let sum = 0,
          count = 0;
        for (let p = 0; p < data.length; p += 4) {
          if (sky.reduce((n, v, k) => n + Math.abs(data[p + k] - v), 0) < 15) continue;
          sum += 0.21 * data[p] + 0.72 * data[p + 1] + 0.07 * data[p + 2];
          count++;
        }
        const row = level === 3 ? 1 : 0;
        light[row] += sum / count;
        areas[row] += count;
        if (!ratios.length)
          ctx.drawImage(canvas, width / 2 - 40, height / 2 - 40, 80, 80, turn * 80, row * 80, 80, 80);
      }
    }
    ratios.push(light[1] / light[0]);
  }
  trees.dispose();
  tree.dispose();
  maps.dispose();
  renderer.dispose();
  return { ratios, area: areas[1] / areas[0], warmMs, atlasBytes: trees.atlasBytes, strip: strip.toDataURL() };
}
