import { build } from 'esbuild';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { settings } from './studio-player.mjs';

// A classic script works with a file URL. Bundle imports ahead of publication,
// including lazy chunks. No editor, service worker or network server at launch.
export async function gameKit(family) {
  const driving = family === 'curbside';
  const root = resolve('examples', driving ? 'curbside-city' : 'tethered');
  const version = JSON.parse(readFileSync(resolve(root, 'release.json'), 'utf8')).version;
  const engine = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const result = await build({
    ...settings,
    outdir: 'players',
    loader: { '.webp': 'dataurl', '.woff2': 'dataurl' },
    format: 'esm',
    target: 'es2022',
    write: false,
    entryPoints: ['examples/studio/game/' + family + '.ts'],
    define: {
      'import.meta.url': 'location.href',
      'import.meta.env': JSON.stringify({ PROD: true, VITE_APP_VERSION: engine }),
      __VERSION__: JSON.stringify(version),
      __BUILD__: '"Studio"',
      __TETHER_RULES__: '"offline"',
      'window.localStorage': 'studioLocal',
      'window.sessionStorage': 'studioSession',
      localStorage: 'studioLocal',
      sessionStorage: 'studioSession',
    },
    plugins: [
      {
        name: 'release-text',
        setup(b) {
          // The offline player reads GLBs from the adjacent packed scripts. Native
          // preload links would request a second copy that does not exist on disk.
          b.onLoad({ filter: /curbside-city[\\/]game\.ts$/ }, ({ path }) => ({
            contents: readFileSync(path, 'utf8').replace(
              'document.head.appendChild(link);',
              "if (link.rel !== 'preload' || link.as !== 'fetch') document.head.appendChild(link);",
            ),
            loader: 'ts',
          }));
          b.onResolve({ filter: /\.md\?raw$/ }, (args) => ({
            path: resolve(args.resolveDir, args.path.split('?')[0]),
            namespace: 'text',
          }));
          b.onLoad({ filter: /.*/, namespace: 'text' }, (args) => ({
            contents: readFileSync(args.path, 'utf8'),
            loader: 'text',
          }));
        },
      },
    ],
  });
  const js =
    '(async()=>{let studioLocal,studioSession;' +
    result.outputFiles[0].text +
    '\n})().catch(e=>{console.error(e);const p=document.createElement("p");p.textContent="Could not start. "+e.message;p.style="position:fixed;top:20%;background:#221c2b;color:white;padding:20px;z-index:99999";document.body.append(p)})';
  const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    .replaceAll('%VITE_APP_VERSION%', engine)
    .replace(/<link rel="stylesheet" href="\.\/ui\/([a-z]+\.css)" \/>/g, (_, file) => {
      if (file === 'tokens.css') return '';
      const css = readFileSync(resolve(root, 'ui', file), 'utf8').replace(
        /url\('\.\/(fonts\/[^']+)'\)/g,
        (_, font) =>
          "url('data:font/woff2;base64," + readFileSync(resolve(root, 'ui', font)).toString('base64') + "')",
      );
      return '<style>' + css + '</style>';
    })
    .replace(
      '</head>',
      '<style>' +
        result.outputFiles
          .filter((f) => f.path.endsWith('.css'))
          .map((f) => f.text)
          .join('\n') +
        '</style></head>',
    )
    .replace(/<link [^>]*href="\.\.\/assets[^>]+>/g, '')
    .replace(/<a\b[^>]*href="[^"]*\.html"[^>]*>[\s\S]*?<\/a\s*>/g, '')
    .replace(/<script>[\s\S]*?<\/script>/g, '')
    .replace(/<script type="module" src="[^"]+"><\/script>/, '<script src="./' + family + '.js"></script>');
  const assets = [];
  for (const dir of driving ? ['curbside', 'render-lab/basis', 'vfx/sfxlab'] : ['tethered']) {
    const base = resolve('examples/public/assets', dir);
    for (const entry of readdirSync(base, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const path = (entry.parentPath.slice(base.length + 1) + '/' + entry.name)
        .replaceAll('\\', '/')
        .replace(/^\//, '');
      if (/^(maps|icons|screenshots)\//.test(path)) continue;
      assets.push(dir + '/' + path);
    }
  }
  return {
    [family + '.html']: html.replace(
      '</head>',
      driving ? '<!-- ' + readFileSync(resolve(root, 'ui/fonts/OFL.txt'), 'utf8') + ' --></head>' : '</head>',
    ),
    [family + '.js']: js,
    [family + '.json']: JSON.stringify(assets.sort()),
  };
}
export function studioGameKits() {
  return {
    name: 'studio-game-kits',
    async generateBundle() {
      for (const family of ['curbside', 'tether']) {
        for (const [file, source] of Object.entries(await gameKit(family)))
          this.emitFile({ type: 'asset', fileName: 'players/' + file, source });
      }
    },
    configureServer(server) {
      const cached = new Map();
      server.watcher.on('change', () => cached.clear());
      server.middlewares.use('/players', async (req, res, next) => {
        const match = /^\/(curbside|tether)\.(html|js|json)$/.exec(req.url?.split('?')[0]);
        if (!match) return next();
        try {
          if (!cached.has(match[1])) cached.set(match[1], gameKit(match[1]));
          const files = await cached.get(match[1]);
          res.setHeader(
            'Content-Type',
            { js: 'text/javascript', html: 'text/html', json: 'application/json' }[match[2]] +
              '; charset=utf-8',
          );
          res.end(files[match[0].slice(1)]);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
