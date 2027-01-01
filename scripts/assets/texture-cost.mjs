// Compare one cold KTX2Loader per group with the same textures from the native image loader.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { createHash } from 'node:crypto';
import { read } from '../models-table.mjs';
import { root, cache, embedded } from './inventory.mjs';
const each = process.argv.includes('--each');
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
   const ms=performance.now()-start;
   let bytes=0;
   if(ktx){
    for(const m of t.mipmaps)bytes+=m.data.byteLength;
    if(!bytes)throw Error('No mip data for '+name);
   }else{
    let {width:w,height:h}=t.image;
    for(;;){
      bytes+=w*h*4;
      if(w===1&&h===1)break;
      w=Math.max(1,w>>1);h=Math.max(1,h>>1);
    }
   }
   rows.push({name,ms:Math.round(ms),format:t.format,bytes});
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
const aliases = new Map();
const groups = each
  ? []
  : [
      ['asphalt', 'grass', 'soil'].map((k) => 'curbside/materials/' + k + '-1024.webp'),
      ['room', 'burn', 'weather'].map((k) => 'signoff/' + k + '-light.png'),
      ['grating', 'plate'].map((k) => 'tethered/tex/' + k + '_albedo.jpg'),
    ];
// Give each embedded image a standalone URL. A hash in a GLB slot name
// would otherwise be interpreted as a fragment and dropped from the URL.
const resources = new Map();
for (const [index, row] of pictures.entries()) {
  const { name, key } = row;
  if (!each && !groups.some((group) => group.includes(name))) continue;
  if (row.error) throw Error(name);
  const [file, slot] = name.split('#');
  const source =
    slot === undefined ? readFileSync(join(root, file)) : embedded(read(join(root, file)))[Number(slot)].data;
  const ext = source[0] === 137 ? 'png' : source[0] === 255 ? 'jpg' : 'webp';
  const url = each ? 'slot-' + index + '.' + ext : name;
  if (each) {
    if (index % 12 === 0) groups.push([]);
    groups.at(-1).push(url);
  }
  aliases.set(url, name);
  resources.set('/' + url, gzipSync(source, { level: 9 }));
  resources.set('/' + url + '.ktx2', gzipSync(readFileSync(join(cache, 'textures', key + '.ktx2')), { level: 9 }));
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
  // A completed pass is reusable after a browser interruption only when both
  // the inputs and measurement code still match. The default starts fresh.
  const id = createHash('sha256')
    .update(readFileSync(new URL(import.meta.url)))
    .update(readFileSync('package-lock.json'))
    .update(js);
  for (const [name, blob] of resources) id.update(name).update(blob);
  const stamp = id.digest('hex');
  const path = join(cache, each ? 'texture-slots.json' : 'texture-cost.json');
  let data = [];
  if (each && process.argv.includes('--resume')) {
    const old = JSON.parse(readFileSync(path));
    if (old.stamp !== stamp) throw Error('The trial changed. Run again without --resume.');
    data = old.data;
  }
  let pass = 0;
  for (const names of groups)
    for (let i = 0; i < 3; i++)
      for (const ktx of i === 1 ? [true, false] : [false, true]) {
        if (pass++ < data.length) continue;
        const rows = await p.evaluate(([list, k]) => window.run(list, k), [names, ktx]);
        for (const row of rows) row.name = aliases.get(row.name);
        data.push({ ktx, rows });
        console.log(pass, '/', groups.length * 6, ktx ? 'KTX2' : 'native', rows.length);
        writeFileSync(path, JSON.stringify(each ? { stamp, data } : data));
      }
} finally {
  await browser.close();
  server.close();
}
