import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const shots = process.env.ROADMAP_SHOTS ?? 'dist/decal-review';
mkdirSync(shots,{recursive:true});
const server = await createServer({plugins:[{name:'decal-review',configureServer(server) {
  server.middlewares.use('/review.html',(_,res)=>{
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width"><body></body>');
  });
}}],cacheDir:'node_modules/.vite-decal-review',server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'});
await server.listen();
const browser = await launchGpuBrowser();
const gl = process.argv.includes('--webgl');
try {
  for (const phone of [true,false]) {
    const page = await browser.newPage({viewport:phone ? {width:844,height:390} : {width:1280,height:600},
      hasTouch:phone,isMobile:phone});
    const errors = [];
    page.on('response',r=>{ if (r.status()>=400) errors.push(r.url()); });
    page.on('pageerror', e=>errors.push(String(e)));
    page.on('console', e=>{if(e.type()==='error') errors.push(e.text());});
    const url = server.resolvedUrls.local[0];
    await page.goto(url+'review.html'+(gl?'?backend=webgl':''));
    await page.evaluate(async ({path,phone})=>{
      window.frame = await (await import(path)).street(phone);
    },{path:'/@fs/'+process.cwd()+'/scripts/studio-decal-street.mjs',phone});
    for (const distance of [5.5,15]) for (const rain of [false,true]) for (const wall of [true,false]) {
      const name = [phone?'phone':'high',rain?'rain':'day',distance,wall?'wall':'street'].join('-');
      const stats = await page.evaluate(args=>window.frame(...args),[wall,rain,distance]);
      console.log(name,JSON.stringify(stats));
      assert.equal(stats.backend,gl?'WebGL 2':'WebGPU');
      await page.screenshot({path:join(shots,name+'.png')});
    }
    assert.deepEqual(errors,[]);
    await page.close();
    if (process.argv.includes('--phone')) break;
  }
} finally {
  await browser.close();
  await server.close();
}
