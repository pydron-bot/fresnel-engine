// node run-repo.mjs <script and args>: a dev server, then the repo's script against it.
import { serve } from './server.mjs';
import { spawn } from 'node:child_process';
const s = await serve();
const child = spawn('node', ['--import', new URL('./gpu-preload.mjs', import.meta.url).pathname, ...process.argv.slice(2)], { cwd: '/home/runner/work/fresnel-engine/fresnel-engine', stdio: 'inherit', env: { ...process.env, GAME_BASE: `http://127.0.0.1:${s.port}/` } });
const code = await new Promise((r) => child.on('exit', r));
await s.close(); process.exit(code ?? 1);
