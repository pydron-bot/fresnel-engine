import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dest = process.env.ROADMAP_SHOTS;
if (dest) mkdirSync(dest,{recursive:true});
const gl = process.argv.includes('--webgl');
const server = await createServer({cacheDir:'node_modules/.vite-relief',server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'});
await server.listen();
const browser = await launchGpuBrowser();
try {
  for (const id of ['sienna','petrol','cornflower']) {
    if (process.argv.includes('--face') && id !== 'sienna') continue;
    const page = await browser.newPage({viewport:{width:760,height:980}});
    const errors = [];
    page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
    page.on('console',m=>{if(m.type()==='error'||/device lost|THREE.TSL/i.test(m.text())){console.error(m.text().slice(0,300));errors.push(m.text())}});
    await page.goto(server.resolvedUrls.local[0]+'studio-person/index.html?person='+id+(gl?'&webgl':''));
    await page.waitForFunction(()=>!!window.portrait);
    for (const phone of [true,false]) {
      const views = {
        fit:['streetView',0,'Rest',0,0.12], walk:['streetView',0,'Walk',.33,.63],
        back:['hairline',1.32,2.74,false], coat:['halfFigure',.37],
        side:['portrait',2,{}],
      };
      if (id==='sienna') Object.assign(views,{
        left:['portrait',0,{},5],right:['portrait',0,{},6],rear:['portrait',0,{},7],
        cheek:['hairline',.84,.72,false,6], front:['portrait',0,{}],
        distant:['streetView',1,'Walk',.33,.63],
      });
      for(const [view, [fn,...args]] of Object.entries(views)) {
        if (process.argv.includes('--face') && !['left','right','rear','cheek','front'].includes(view)) continue;
        const stats = await page.evaluate(({fn,phone,args})=>window[fn](phone,...args),{fn,phone,args});
        assert.equal(stats.backend,gl?'WebGL 2':'WebGPU');
        const name = [id,phone?'phone':'high',view].join('-');
        console.log(name,stats.triangles,stats.drawCalls);
        if (phone && (view==='fit'||view==='walk')) assert.ok(stats.triangles<12000);
        if (dest) await page.locator('canvas').screenshot({path:join(dest,name+'.png')});
      }
    }
    await page.close();
    assert.deepEqual(errors,[]);
  }
} finally {
  await browser.close();
  await server.close();
}
