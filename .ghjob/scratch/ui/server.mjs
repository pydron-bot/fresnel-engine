// One fresh dev server per run, so it always serves what is on disk now.
import { createServer } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/vite/dist/node/index.js';
const W = '/home/runner/work/fresnel-engine/fresnel-engine';
export async function serve() {
  process.chdir(W);
  const s = await createServer({ configFile: W + '/vite.config.ts', root: W + '/examples', cacheDir: '/tmp/scratch/ui/vitecache', logLevel: 'warn',
    optimizeDeps: { entries: ['curbside-city/index.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: ['/home/runner/work/fresnel-engine/fresnel-engine'] } } });
  await s.listen();
  process.chdir('/tmp/scratch/ui');
  return { port: s.httpServer.address().port, close: () => s.close() };
}
