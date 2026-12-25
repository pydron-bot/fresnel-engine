import { hashText } from '../../../src/experimental/canonicalJson';
import { writeZip } from '../../../src/experimental/zipWriter';

export type Preset = {
  id: string;
  label: string;
  base: 'web' | 'pwa' | 'single';
  accent?: string;
  subtitle?: string;
  seconds?: number;
};
export const presets: Preset[] = [
  { id: 'web', label: 'Web page', base: 'web' },
  { id: 'pwa', label: 'Installable web app', base: 'pwa' },
  { id: 'single', label: 'Single file', base: 'single' },
];
export type Player = { script: string; icons: Record<string, string> };
const html = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

// Scope the cache to this installation. An update never removes another game's offline data.
function worker(paths: string[], digest: string) {
  return `const prefix='studio:'+self.registration.scope+'|',version=prefix+'${digest}';
const urls=${JSON.stringify(paths)}.map(path=>new URL(path,self.registration.scope).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  url.search='';
  const target=url.href===self.registration.scope?urls[0]:url.href;
  if(urls.includes(target))e.respondWith(caches.open(version).then(c=>c.match(target)).then(r=>r||fetch(e.request)));
});`;
}

/** No runtime base URL, upload, machine paths, timestamps or browser-specific compression. */
export async function buildSite(name: string, json: string, preset: Preset, player: Player) {
  const pwa = preset.base === 'pwa',
    single = preset.base === 'single';
  const accent = preset.accent ?? '#80eed3';
  if (!/^#[\da-f]{6}$/i.test(accent)) throw Error('Choose a six-digit accent colour.');
  const files = new Map<string, ArrayBuffer>();
  const script = single
    ? '<script>' + player.script.replace(/<\/script/gi, '<\\/script') + '</script>'
    : '<script src="./player.js"></script>';
  const head = pwa
    ? '<link rel="manifest" href="./game.webmanifest"><link rel="apple-touch-icon" href="./192.png">'
    : '';
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${html(name)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="icon" href="data:,"><meta name="theme-color" content="#101c29">${head}
<style>
*{box-sizing:border-box}body{margin:0;background:#101c29;color:#eefaff;font:600 16px system-ui;touch-action:none;user-select:none;overflow:hidden;--accent:${accent}}
canvas,#hud,#cover{position:absolute;inset:0;width:100%;height:100%;outline:none}
#cover{display:grid;place-content:center;text-align:center;background:radial-gradient(ellipse at top,#214958,#101c29 76%);padding:24px;overflow:auto}
h1{font-size:clamp(2rem,7vw,5rem);line-height:1;letter-spacing:-.05em;overflow-wrap:anywhere;margin:.3em 0}
p{max-width:38rem;margin:.5rem auto 1.2rem;line-height:1.6;color:#c3d6df}
button{border:1px solid #ffffff4d;border-radius:18px;color:white;background:#101c29d9;font:inherit;min-width:48px;min-height:48px;touch-action:none}
#start{justify-self:center;min-width:180px;padding:14px 25px;color:#101c29;background:var(--accent)}
#pad{position:absolute;bottom:max(12px,env(safe-area-inset-bottom));left:max(10px,env(safe-area-inset-left));right:max(10px,env(safe-area-inset-right));display:flex;gap:6px;align-items:center}
#pad button{font-size:1.45rem;flex:1 1 0;max-width:82px;height:clamp(50px,15vh,78px)}
#pad button:nth-child(3){margin-inline:auto;max-width:48px;height:48px;font-size:1rem}
#pad button:active,#pad button[aria-pressed=true]{background:var(--accent);color:#101c29}
#hud{height:auto;pointer-events:none}#cover small{letter-spacing:.14em;color:var(--accent)}[hidden]{display:none!important}
</style><body><canvas tabindex="0" aria-label="Game"></canvas><div id="hud"></div><div id="pad" hidden></div>
<section id="cover" data-limit="${Number(preset.seconds ?? 0)}"><small id="tag">LOADING</small><h1>${html(name)}</h1>${preset.subtitle ? '<strong>' + html(preset.subtitle) + '</strong>' : ''}<p id="hint">Preparing the game…</p><button id="start" hidden>Play</button></section>
<script type="application/json" id="data">${json}</script>${script}</body></html>`;
  files.set('index.html', bytes(page));
  if (!single) files.set('player.js', bytes(player.script));
  if (pwa) {
    const icons = [192, 512].map((n) => {
      const src = n + '.png';
      files.set(src, Uint8Array.from(atob(player.icons[src]), (s) => s.charCodeAt(0)).buffer);
      return { src, sizes: n + 'x' + n, type: 'image/png' };
    });
    const manifest = JSON.stringify({
      name,
      short_name: Array.from(name).slice(0, 12).join(''),
      start_url: './index.html',
      scope: './',
      display: 'standalone',
      theme_color: '#101c29',
      background_color: '#101c29',
      icons,
    }).replaceAll('<', '\\u003c');
    files.set('game.webmanifest', bytes(manifest));
    const digest = await hashText(JSON.stringify([page, player.script, manifest, player.icons]));
    files.set('sw.js', bytes(worker([...files.keys()], digest)));
  }
  const blob = single
    ? new Blob([files.get('index.html')!], { type: 'text/html' })
    : await writeZip(
        [...files].map(([path, data]) => [path, async () => data]),
        false,
      );
  return { files, blob, extension: single ? '.html' : '.zip' };
}
