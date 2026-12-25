import { hashText } from '../../../src/experimental/canonicalJson';
import { offlineWorkerSource } from '../../../src/offline/worker';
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
const html = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** Inside a script tag these two would end it early, or keep it from ending. Both mean the same in a string. */
const inline = (script: string) => script.replace(/<\/script/gi, '<\\/script').replaceAll('<!--', '<\\!--');
const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

/** What fits under an icon: whole words, or else whole characters. Not `Intl.Segmenter`, whose rules differ by browser. */
export function shortName(name: string) {
  if (name.length <= 12) return name.trim();
  const words = name.slice(0, 13).match(/^(.*\S)\s/)?.[1];
  if (words) return words.trim();
  let short = '';
  for (const c of name) {
    if (short.length + c.length > 12) break;
    short += c;
  }
  return short;
}

/**
 * The finished files of a game. No runtime base URL, upload, machine paths, timestamps or browser-specific compression:
 * the same project gives the same bytes everywhere. Everything in it that somebody typed is escaped here or in `json`.
 */
export async function buildSite({ id, name }: { id: string; name: string }, json: string, preset: Preset, player: Player) {
  const pwa = preset.base === 'pwa',
    single = preset.base === 'single';
  const accent = preset.accent ?? '#80eed3';
  if (!/^#[\da-f]{6}$/i.test(accent)) throw Error('Choose a six-digit accent colour.');
  const files = new Map<string, ArrayBuffer>();
  const script = single
    ? '<script>' + inline(player.script) + '</script>'
    : '<script src="./player.js"></script>';
  const head = pwa
    ? `<link rel="manifest" href="./game.webmanifest"><link rel="icon" href="./192.png"><link rel="apple-touch-icon" href="./180.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="${html(shortName(name))}">`
    : '<link rel="icon" href="data:,">';
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${html(name)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#101c29">${head}
<style>
*{box-sizing:border-box}body{margin:0;background:#101c29;color:#eefaff;font:600 16px system-ui;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;overscroll-behavior:none;overflow:hidden;--accent:${accent}}
canvas,#hud,#cover{position:absolute;inset:0;width:100%;height:100%;outline:none}
#cover{display:grid;place-content:safe center;text-align:center;background:radial-gradient(ellipse at top,#214958,#101c29 76%);padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));overflow:auto;touch-action:pan-y}
h1{font-size:clamp(2rem,7vw,5rem);line-height:1;letter-spacing:-.05em;overflow-wrap:anywhere;margin:.3em 0}
p{max-width:38rem;margin:.5rem auto 1.2rem;line-height:1.6;color:#c3d6df}
button{border:1px solid #ffffff4d;border-radius:18px;color:white;background:#101c29d9;font:inherit;min-width:48px;min-height:48px;touch-action:none}
#start{justify-self:center;min-width:180px;padding:14px 25px;color:#101c29;background:var(--accent)}
#pad{position:absolute;bottom:max(12px,env(safe-area-inset-bottom));left:max(10px,env(safe-area-inset-left));right:max(10px,env(safe-area-inset-right));display:flex;gap:6px;align-items:center}
#pad button{font-size:1.45rem;flex:1 1 0;max-width:82px;height:clamp(50px,15vh,78px)}
#pad button:nth-child(3){margin-inline:auto;max-width:48px;height:48px;font-size:1rem}
#pad button:active,#pad button[aria-pressed=true]{background:var(--accent);color:#101c29}
#cover .app{display:grid;justify-items:center;gap:8px;margin-top:18px;font-size:.85rem;color:#c3d6df}.app p{margin:0;max-width:26rem}.app button{padding:0 18px;font-size:1rem}
#hud{height:auto;pointer-events:none}#cover small{letter-spacing:.14em;color:var(--accent)}[hidden]{display:none!important}
</style><body><canvas tabindex="0" aria-label="Game"></canvas><div id="hud"></div><div id="pad" hidden></div>
<section id="cover" data-limit="${Number(preset.seconds ?? 0)}"><small id="tag">LOADING</small><h1>${html(name)}</h1>${preset.subtitle ? '<strong>' + html(preset.subtitle) + '</strong>' : ''}<p id="hint">Preparing the game…</p><button id="start" hidden>Play</button></section>
<script type="application/json" id="data">${json}</script>${script}</body></html>`;
  files.set('index.html', bytes(page));
  if (!single) files.set('player.js', bytes(player.script));
  if (pwa) {
    const icon = (n: number, purpose: string) => ({ src: './' + n + '.png', sizes: n + 'x' + n, type: 'image/png', purpose });
    for (const n of [180, 192, 512])
      files.set(n + '.png', Uint8Array.from(atob(player.icons[n + '.png']), (s) => s.charCodeAt(0)).buffer);
    const manifest = JSON.stringify({
      name,
      short_name: shortName(name),
      description: preset.subtitle ?? name + ', a game that also plays without a network.',
      // Browsers tell installed apps apart by this. The folder a game ends up in isn't known here; the project is.
      id: '/fresnel-studio/' + id + '/',
      start_url: './',
      scope: './',
      display: 'fullscreen',
      display_override: ['fullscreen', 'standalone'],
      orientation: 'any',
      theme_color: '#101c29',
      background_color: '#101c29',
      categories: ['games'],
      icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')],
    }).replaceAll('<', '\\u003c');
    files.set('game.webmanifest', bytes(manifest));
    // One name for whatever game is in this folder: a new one replaces the old one's stored files.
    const stored = { id: 'studio-game', files: [...files.keys()], sizes: [...files.values()].map((f) => f.byteLength) };
    const revision = await hashText(
      JSON.stringify([page, player.script, manifest, player.icons, offlineWorkerSource({ ...stored, revision: '' })]),
    );
    files.set('sw.js', bytes(offlineWorkerSource({ ...stored, revision })));
  }
  const blob = single
    ? new Blob([files.get('index.html')!], { type: 'text/html' })
    : await writeZip(
        [...files].map(([path, data]) => [path, async () => data]),
        false,
      );
  return { files, blob, extension: single ? '.html' : '.zip' };
}
