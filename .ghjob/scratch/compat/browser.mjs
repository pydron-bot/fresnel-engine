import { spawnSync } from 'node:child_process';
const run = (name, cmd) => { const r = spawnSync('bash', ['-c', cmd], { cwd: '/home/runner/work/fresnel-engine/fresnel-engine', stdio: 'inherit' }); console.log(name, r.status); };
run('browser', 'node /tmp/scratch/compat/browser2.mjs');
run('build', 'npm run build > /tmp/scratch/compat/build.log 2>&1');
run('pack', 'npm run test:package > /tmp/scratch/compat/pack.log 2>&1');
