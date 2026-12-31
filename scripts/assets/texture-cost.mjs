// Compare one cold KTX2Loader per group with the same textures from the native image loader.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { root, cache } from './inventory.mjs';
const js = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
 import {WebGPURenderer,TextureLoader} from 'three/webgpu';
 import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
 const r=new WebGPURenderer();
 window.start=()=>r.init();
 window.run=async(names,ktx)=>{
  const loader=ktx?new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(1).detectSupport(r):new TextureLoader();
  const rows=[];
  try{for(const name of names){
   const start=performance.now(), t=await loader.loadAsync('/'+name+(ktx?'.ktx2':'')+'?run='+performance.now());
   rows.push({name,ms:Math.round(performance.now()-start),format:t.format});
   t.dispose();
  }}finally{if(ktx)loader.dispose()}
  return rows;
 }
`,
    },
    bundle: true,
    format: 'esm',
    write: false,
    minify: true,
  })
).outputFiles[0].contents;
const pictures = JSON.parse(readFileSync(join(cache, 'pictures.json')));
const groups = [
  ['asphalt', 'grass', 'soil'].map((k) => 'curbside/materials/' + k + '-1024.webp'),
  ['room', 'burn', 'weather'].map((k) => 'signoff/' + k + '-light.png'),
  ['grating', 'plate'].map((k) => 'tethered/tex/' + k + '_albedo.jpg'),
];
const resources = new Map();
for (const name of groups.flat()) {
  const row = pictures.find((p) => p.name === name);
  if (!row || row.error) throw Error(name);
  resources.set('/' + name, gzipSync(readFileSync(join(root, name)), { level: 9 }));
  resources.set(
    '/' + name + '.ktx2',
    gzipSync(readFileSync(join(cache, 'textures', row.key + '.ktx2')), { level: 9 }),
  );
}
for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm'])
  resources.set('/basis/' + file, gzipSync(readFileSync(join(root, 'render-lab/basis', file)), { level: 9 }));
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const file = resources.get(path);
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<link rel="icon" href="data:,">');
    return;
  }
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  const type = path.endsWith('js')
    ? 'text/javascript'
    : path.endsWith('wasm')
      ? 'application/wasm'
      : 'image/' + path.split('.').pop().replace('jpg', 'jpeg');
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Encoding': 'gzip',
    'Content-Length': file.length,
    'Cache-Control': 'no-store',
  });
  res.end(file);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await launchGpuBrowser('vulkan');
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  p.on('pageerror', (e) => console.log(e.message));
  await p.goto('http://127.0.0.1:' + server.address().port);
  await p.addScriptTag({ type: 'module', content: new TextDecoder().decode(js) });
  await p.waitForFunction(() => typeof window.start === 'function');
  await p.evaluate(() => window.start());
  const session = await p.context().newCDPSession(p);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 45,
    downloadThroughput: 1250000,
    uploadThroughput: 250000,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const data = [];
  for (const names of groups)
    for (let i = 0; i < 3; i++)
      for (const ktx of i === 1 ? [true, false] : [false, true]) {
        const rows = await p.evaluate(([list, k]) => window.run(list, k), [names, ktx]);
        data.push({ ktx, rows });
        console.log(ktx, JSON.stringify(rows));
        writeFileSync(join(cache, 'texture-cost.json'), JSON.stringify(data));
      }
} finally {
  await browser.close();
  server.close();
}
