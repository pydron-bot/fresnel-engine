import { writeZip } from '../../../src/experimental/zipWriter';
import { encodeAsset } from '../../../src/experimental/worldAssets';
import type { campaign, Menu } from './book';
import { make, button } from '../project/sheet';

type Game = ReturnType<typeof campaign>;
export function start(menu: Menu, i: number) {
  const map = menu.family === 'tether' ? 'custom:stage-' + i : 'custom';
  return 'players/' + menu.family + '.html?map=' + map + '&play=1&view=chase&level=' + i;
}

const home = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Play</title><style>
*{box-sizing:border-box}body{color:#f3f6fa;background:radial-gradient(ellipse at 100% 0,#205460,transparent 60%),#0b1521;margin:0;min-height:100dvh;display:grid;place-items:center;font:16px system-ui}
main{width:min(100%,480px);padding:32px 24px;overflow-wrap:anywhere}b{letter-spacing:.23em;text-transform:uppercase;color:#93e8d6;font-size:12px}
h1{font-size:clamp(36px,10vw,60px);line-height:1.02;margin:16px 0 32px}a{display:block;color:inherit;text-decoration:none;background:#1b3042;border:1px solid #49647a;border-radius:14px;padding:16px;margin:10px 0;font-weight:650}
a:first-of-type{color:#09262a;background:#8cedd4;text-align:center;margin-bottom:28px}
</style><main><b></b><h1></h1></main><script src="settings.js"></script>
<script>
const [menu,other]=window.gameMenus,main=document.querySelector('main');
document.title=document.querySelector('h1').textContent=menu.title;
document.querySelector('b').textContent=menu.family+' / '+menu.names.length+(menu.family==='tether'?' arenas':' towns');
function link(text,i){const a=document.createElement('a');a.textContent=text;a.href=menu.urls[i];main.append(a)}
link('Play',menu.first);menu.names.forEach(link);
if(other){
 const h=document.createElement('h2');h.textContent=other.family==='tether'?'Arenas':'Towns';main.append(h);
 other.names.forEach((text,i)=>{const a=document.createElement('a');a.textContent=text;a.href=other.urls[i];main.append(a)});
}
</script></html>`;
function assignment(name: string, value: unknown) {
  return (
    'window.' +
    name +
    '=JSON.parse(' +
    JSON.stringify(JSON.stringify(value)).replaceAll('<', '\\u003c') +
    ');'
  );
}
async function get(path: string) {
  const response = await fetch('../' + path);
  if (!response.ok) throw Error('Could not load ' + path + '. Connect and try exporting again.');
  return response;
}
export async function publish(
  game: Game,
  progress: (p: { done: number; total: number }) => void,
  other?: Game,
) {
  const games = other ? [game, other] : [game];
  const assets: string[] = [];
  const files: Parameters<typeof writeZip>[0][number][] = [['index.html', async () => home]];
  for (const [index, part] of games.entries()) {
    const base = 'players/' + part.menu.family;
    const prefix = index ? part.menu.family + '-' : '';
    const paths: string[] = await (await get(base + '.json')).json();
    for (const path of paths) if (!assets.includes(path)) assets.push(path);
    for (const ext of ['.js', '.html'])
      files.push([base + ext, async () => (await get(base + ext)).arrayBuffer()]);
    part.menu.names.forEach((_, i) =>
      files.push(['levels/' + prefix + i + '.js', async () => assignment('gameLevel', await part.level(i))]),
    );
    if (part.menu.soundtrack)
      files.push([prefix + 'score.js', async () => assignment('gameScore', await part.score())]);
  }
  files.push([
    'settings.js',
    async () =>
      assignment(
        'gameMenus',
        games.map(({ menu }) => ({ ...menu, assets, urls: menu.names.map((_, i) => start(menu, i)) })),
      ),
  ]);
  assets.forEach((path, i) =>
    files.push([
      'data/' + i + '.js',
      async () =>
        'window.studioBytes[' +
        i +
        ']="' +
        encodeAsset(await (await get('assets/' + path)).arrayBuffer()) +
        '";',
    ]),
  );
  return writeZip(files, true, progress);
}
export async function preview(game: Game, other?: Game) {
  const dialog = make('dialog');
  const frame = make('iframe');
  frame.title = game.menu.title;
  dialog.style.cssText =
    'width:100%;height:100dvh;max-width:none;max-height:none;border:none;padding:0;background:#101921;overflow:hidden';
  frame.style.cssText = 'width:100%;height:calc(100% - 48px);border:none;display:block';
  const close = button('End play', () => dialog.close());
  close.style.cssText = 'min-height:44px;padding:6px 14px;font-size:14px;margin-left:auto';
  const bar = make('div');
  bar.style.cssText = 'display:flex;gap:12px;align-items:center;padding:0 10px;height:48px;color:white';
  const title = make('strong', game.menu.title);
  title.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  bar.append(title, close);
  Object.assign(window, { studioPreview: other ? [game, other] : [game] });
  frame.src = '../' + start(game.menu, game.menu.first) + '&preview=1';
  dialog.append(bar, frame);
  document.body.append(dialog);
  dialog.showModal();
  await new Promise<void>((done) => (dialog.onclose = () => done()));
  dialog.remove();
  Reflect.deleteProperty(window, 'studioPreview');
}
