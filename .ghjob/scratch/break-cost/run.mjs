import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process';
const root='/home/runner/work/fresnel-engine/fresnel-engine'; const req=createRequire(root+'/package.json'); const { build } = req('esbuild');
const [file,...rest]=process.argv.slice(2); const out=file.replace(/\.ts$/,'.out.mjs');
await build({ entryPoints:[file], bundle:true, format:'esm', platform:'node', outfile:out, logLevel:'error', nodePaths:['/home/runner/work/fresnel-engine/fresnel-engine/node_modules'], alias:{'fresnel-engine/experimental':root+'/src/experimental/index.ts','fresnel-engine':root+'/src/index.ts'}, minify: false });
process.exit(spawnSync('node',[...rest.filter(a=>a.startsWith('--')),out,...rest.filter(a=>!a.startsWith('--'))],{stdio:'inherit'}).status);
