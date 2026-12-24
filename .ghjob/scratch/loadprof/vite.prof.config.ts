import { resolve } from 'node:path';
import base from './vite.config';
const b = base as any;
export default { ...b, build: { ...b.build, minify: false, sourcemap: true, outDir: process.env.PROF_OUT, emptyOutDir: true,
  rollupOptions: { ...b.build.rollupOptions, input: { curbside: resolve(__dirname, 'examples/curbside-city/index.html') } } } };
