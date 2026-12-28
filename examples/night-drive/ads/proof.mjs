// Mount alongside the shared road for review. Leave the lead's entry point alone.
import { createServer } from 'vite';
import { launchGpuBrowser } from '../../../scripts/headless-gpu.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const out = process.argv[2] ?? '/tmp/night-ads';
mkdirSync(out, { recursive: true });
const server = await createServer({
  configFile: false,
  optimizeDeps: { entries: ['examples/night-drive/index.html'] },
  server: { host: '127.0.0.1', port: 5305 },
  plugins: [
    {
      name: 'board-preview',
      enforce: 'pre',
      transform(src, id) {
        if (!id.endsWith('/night-drive/main.ts')) return;
        return src
          .replace(
            'const savedVis:',
            `
 import {roadAds,signPainter} from './ads/index';
 const painter=signPainter(phone);
 const ads=roadAds(service,painter,e=>{throw e});
 const review=params.get('board');
 if(review==='proof'){
 const c=document.createElement('canvas');c.width=1344;c.height=20*120;
 const ctx=c.getContext('2d')!;
 let bytes=0;
 for(const [i,board] of ads.boards.entries()){
 const image=await painter.draw(board); bytes+=image.width*image.height*4;
 const h=318*image.height/image.width;
 const k=Math.min(1,115/h);
 ctx.drawImage(image,(i%4)*336,Math.floor(i/4)*120,318*k,h*k);image.close()
 }
 Object.assign(window,{proof:{pic:c.toDataURL('image/jpeg',.92),bytes,list:ads.boards.map(b=>[b.id,b.placement.place.s,b.miles,b.exit,service.getExit(b.exit+'-wb')!.s])}});
 ads.dispose();painter.dispose();await new Promise(()=>{})
 }
 scene.add(ads.group);
 ads.update(player.s,initialFrame.position);await ads.ready();
 const savedVis:`,
          )
          .replace(
            'highwaySigns.update(origin, player.s);',
            'highwaySigns.update(origin, player.s);ads.update(player.s,origin,highBeam);',
          );
      },
    },
  ],
});
await server.listen();
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.error(e);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200));
  });
  const url = server.resolvedUrls.local[0] + 'examples/night-drive/?auto=0&view=eye&backend=webgl&tier=phone';
  await page.goto(url + '&board=proof');
  await page.waitForFunction(() => window.proof, null, { timeout: 90000 });
  const { pic, bytes, list } = await page.evaluate(() => window.proof);
  writeFileSync(out + '/faces.jpg', Buffer.from(pic.split(',')[1], 'base64'));
  console.log(list.length, bytes);
  assert.ok(list.length >= 60);
  for (const [i, [id, s, miles, , at]] of list.entries()) {
    assert.ok(Math.abs(at - s - miles * 1609.344) < 0.001, id);
    assert.ok(!i || s - list[i - 1][1] > 150, id);
  }
  for (const [id, d] of [
    ['bug-84-160', 36],
    ['dot-242-2', 41],
    ['inn-240-6', 30],
    ['fuel-242-3', 40],
    ['steak-240-4', 58],
    ['fire-225-17', 46],
    ['fuel-242-0.9', 40],
    ['dot-242-0.45', 65],
    ['inn-240-2', 38],
    ['fuel-240-1.4', 40],
    ['steak-240-0.7', 34],
  ]) {
    if (process.argv.length > 3 && !process.argv.slice(3).includes(id)) continue;
    const s = list.find((item) => item[0] === id)[1] - d;
    await page.goto(
      url + '&s=' + s + (['steak-240-4', 'fire-225-17', 'fuel-240-1.4'].includes(id) ? '&beam=high' : ''),
    );
    await page.waitForFunction(() => window.__nightDriveFrames >= 6, null, { timeout: 90000 });
    await page.screenshot({ path: out + '/' + id + '.jpg', quality: 94 });
    console.log(id, s);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
