import { extname } from 'node:path';
import { siteAddress } from './links.mjs';

/** The two games stand in other folders here than on the site, where the pages' links lead. */
const GAMES = ['examples/curbside-city/index.html', 'examples/tethered/index.html'].map((path) => ['/' + siteAddress(path), path.replace('examples', '')]);
const TYPES = { '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };

/**
 * Vite plugin: `npm run dev` makes `/docs/` on demand, and again after a change. The build has its own config.
 * @returns {import("vite").Plugin}
 */
export function docsDev() {
  return {
    name: 'docs-dev',
    apply: 'serve',
    configureServer(server) {
      let files;
      server.watcher.add(['docs', 'external/storm-rescue/README.md']);
      server.watcher.on('change', (path) => {
        if (/\.(md|json|html|jpg|png)$/.test(path)) files = undefined;
      });
      server.middlewares.use((req, res, next) => {
        const [address, query] = req.url.split(/(?=\?)/);
        const game = GAMES.find(([site]) => site === address);
        if (!game) return next();
        res.writeHead(302, { Location: game[1] + (query ?? '') }).end();
      });
      server.middlewares.use('/docs', async (req, res, next) => {
        const name = decodeURIComponent(req.url.split('?')[0].slice(1)) || 'index.html';
        if (!/^[\w-]+\.(html|json)$|^img\//.test(name)) return next();
        try {
          // Keep the compiler and the Markdown reader outside Vite's config bundle.
          files ??= (await import(new URL('./build.mjs', import.meta.url).href)).docsFiles();
          const file = files.get(name);
          if (file === undefined) return next();
          res.setHeader('Content-Type', TYPES[extname(name)] ?? 'text/html; charset=utf-8');
          if (!name.endsWith('.html')) return res.end(file);
          res.end(await server.transformIndexHtml('/docs/' + name, file.replace('./docs.js', './main.ts')));
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
