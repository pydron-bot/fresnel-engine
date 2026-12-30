/**
 * Is there a picture on the 3D canvas? A page can run its loop, count frames, show its HUD and log nothing while the
 * scene behind it is one flat colour. This looks at the canvas alone, with everything drawn over it hidden.
 *
 *   await watchScene(page);            // before page.goto
 *   const scene = await checkScene(page);   // { state: 'drawn' | 'blank' | 'lost' | 'none', … }
 *
 * `node scripts/scene-check.mjs` checks the check itself on a drawn, a blanked and a lost canvas.
 */
import { pathToFileURL } from 'node:url';

/** Of the picture shrunk to 96×54: fewer different colours than this, and nothing standing out, is a blank. */
export const BLANK = { colours: 6, spread: 1.5 };

/** Note which canvases are drawn on by the GPU, and whether one of them is lost. */
export async function watchScene(page) {
  await page.addInitScript(() => {
    const seen = (window.__scene = { canvases: [], lost: null });
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const context = get.call(this, type, ...rest);
      if (context && /^webg/.test(type) && !seen.canvases.includes(this)) {
        seen.canvases.push(this);
        this.addEventListener('webglcontextlost', () => (seen.lost ??= 'WebGL context lost'));
      }
      return context;
    };
    if (window.GPUAdapter) {
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) {
        const device = await request.apply(this, args);
        device.lost.then((info) => {
          // A page that lets go of its own device isn't broken.
          if (info.reason !== 'destroyed') seen.lost ??= `WebGPU device lost: ${info.message || info.reason}`;
        });
        return device;
      };
    }
  });
}

/** How much there is to see in a PNG (measured in the page: no image library needed here). */
export function measure(page, png) {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, 96, 54);
    const p = g.getImageData(0, 0, 96, 54).data;
    const colours = new Set();
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < p.length; i += 4) {
      const luma = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      sum += luma;
      squares += luma * luma;
      colours.add((p[i] >> 2) * 4096 + (p[i + 1] >> 2) * 64 + (p[i + 2] >> 2));
    }
    const n = p.length / 4;
    return { colours: colours.size, mean: sum / n, spread: Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)) };
  }, png.toString('base64'));
}

export const isBlank = (m) => m.colours < BLANK.colours && m.spread < BLANK.spread;

// A page drawn entirely in Canvas 2D must name its canvas explicitly. A game HUD
// must never substitute for a missing or blank WebGPU or WebGL scene.
export async function checkScene(page, canvas2d) {
  const found = await page.evaluate((selector) => {
    const seen = window.__scene;
    // The one the game is played on: the biggest in view.
    let best = null;
    let area = 0;
    const canvases = selector
      ? Array.from(document.querySelectorAll(selector)).filter((c) => c instanceof HTMLCanvasElement && c.getContext('2d'))
      : seen?.canvases ?? [];
    for (const c of canvases) {
      const r = c.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (c.isConnected && w > 0 && h > 0 && w * h > area) {
        area = w * h;
        best = { x: Math.max(r.left, 0), y: Math.max(r.top, 0), width: w, height: h };
        document.querySelector('[data-scene-check]')?.removeAttribute('data-scene-check');
        c.setAttribute('data-scene-check', '');
      }
    }
    return { lost: seen?.lost ?? null, clip: best };
  }, canvas2d);
  if (found.lost) return { state: 'lost', why: found.lost };
  if (!found.clip) return { state: 'none' };
  // Transparent gaps in a 2D drawing must not reveal the page behind it,
  // especially in the deliberately blacked-out smoke run.
  const backdrop = canvas2d ? 'background:black!important;' : '';
  const style = await page.addStyleTag({
    content: '*{visibility:hidden!important}[data-scene-check]{visibility:visible!important;' + backdrop + '}',
  });
  try {
    const png = await page.screenshot({ clip: found.clip, timeout: 240_000 });
    const m = await measure(page, png);
    return { state: isBlank(m) ? 'blank' : 'drawn', ...m, png };
  } finally {
    await style.evaluate((el) => el.remove()).catch(() => {});
  }
}

async function selfTest() {
  const { launchGpuBrowser } = await import('./headless-gpu.mjs');
  const browser = await launchGpuBrowser();
  const html = (draw) => `<body style="margin:0;background:#024"><canvas width=640 height=360></canvas>
    <div style="position:fixed;inset:0;font:40px sans-serif;color:#fff;background:linear-gradient(90deg,#f008,#0f08)">SCORE 1234 · HEALTH 100</div>
    <script>const c=document.querySelector('canvas'),gl=c.getContext('webgl2',{preserveDrawingBuffer:true});
    const box=(x,y,w,h,r,g,b)=>{gl.enable(gl.SCISSOR_TEST);gl.scissor(x,y,w,h);gl.clearColor(r,g,b,1);gl.clear(gl.COLOR_BUFFER_BIT)};${draw}</script>`;
  const cases = [
    ['a scene under a HUD', 'for(let i=0;i<40;i++)box(i*16,0,16,360,i/40,.4,1-i/40)', 'drawn'],
    ['a dark scene with one lamp', 'box(0,0,640,360,.01,.01,.02);box(300,160,60,60,.5,.4,.2)', 'drawn'],
    ['a HUD over nothing', 'box(0,0,640,360,0,0,0)', 'blank'],
    ['a HUD over one flat colour', 'box(0,0,640,360,.5,.7,.9)', 'blank'],
    ['a lost context', "box(0,0,640,360,1,0,0);gl.getExtension('WEBGL_lose_context').loseContext()", 'lost'],
  ];
  let failed = 0;
  try {
    const spectrum = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await watchScene(spectrum);
    await spectrum.goto('data:text/html,<body style="margin:0"><canvas width=640 height=360 id=spectrum></canvas></body>');
    await spectrum.evaluate(() => {
      const g = document.querySelector('canvas').getContext('2d');
      g.fillStyle = 'orange';
      g.fillRect(0, 180, 640, 180);
    });
    const states = [(await checkScene(spectrum)).state, (await checkScene(spectrum, '#spectrum')).state];
    await spectrum.addStyleTag({ content: 'canvas { filter: brightness(0) }' });
    states.push((await checkScene(spectrum, '#spectrum')).state);
    const correct = states.join() === 'none,drawn,blank';
    console.log(correct ? 'ok' : 'FAIL', '2D spectrum as HUD, as scene and blanked', states);
    if (!correct) failed++;
    await spectrum.close();
    for (const [name, draw, want] of cases) {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
      await watchScene(page);
      await page.route('http://scene.test/', (r) => r.fulfill({ contentType: 'text/html', body: html(draw) }));
      await page.goto('http://scene.test/');
      await page.waitForTimeout(200);
      const { state, colours, spread } = await checkScene(page);
      console.log(`${state === want ? 'ok  ' : 'FAIL'} ${name}: ${state}${colours ? ` (${colours} colours, spread ${spread.toFixed(1)})` : ''}`);
      if (state !== want) failed++;
      await page.close();
    }
  } finally {
    await browser.close();
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await selfTest();
