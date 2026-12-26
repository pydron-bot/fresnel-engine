import base from './vite.config.ts';
export default { ...base, build: { ...base.build, outDir: '/tmp/fd', emptyOutDir: true, rollupOptions: { input: { f: process.cwd() + '/examples/features/fracture/index.html' } } } };
