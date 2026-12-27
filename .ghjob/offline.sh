mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
cat > scripts/offline.mjs <<'EOF_FILE'
import assert from 'node:assert/strict';
import { verifyOffline } from './standalone-offline.mjs';
const query = '?play=1&map=lowkey&view=chase&tier=phone&backend=webgpu&seed=17';
await verifyOffline({ game: 'CURBSIDE', example: 'curbside-city', externalLinks: ['https://deeek.org/'], query, buildSelector: '.badge', rootPage: 'index.html' + query, ready: () => Boolean(window.curbsideDemo),
  async play(page) {
    page.setDefaultTimeout(500_000);
    const ev = (fn, a) => page.evaluate(async ([f, a]) => { while (!document.body?.isConnected) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); }); return (0, eval)(`(${f})`)(a); }, [String(fn), a]);
    const until = async (fn, a) => { for (let i = 0; i < 1200; i++) { if (await ev(fn, a).catch(() => 0)) return; await new Promise((r) => setTimeout(r, 300)); } throw new Error('never: ' + fn); };
    await until(() => window.curbsideDemo.loop.isRunning && window.curbsidePage.map);
    const place = (to, d) => ev(([to, d]) => { const D = window.curbsideDemo, r = D.crossing.roads.find((q) => q.to === to); let k = 0; while (k + 2 < r.xs.length && d > r.ds[k + 1]) k++; const l = r.ds[k + 1] - r.ds[k], f = (d - r.ds[k]) / l; const x = r.xs[k] + (r.xs[k + 1] - r.xs[k]) * f, z = r.zs[k] + (r.zs[k + 1] - r.zs[k]) * f, ox = (r.xs[k] - r.xs[k + 1]) / l, oz = (r.zs[k] - r.zs[k + 1]) / l; D.teleport(x - oz * 3.2, z + ox * 3.2, Math.atan2(ox, oz)); }, [to, d]);
    for (const to of ['palmera', 'lowkey']) {
      await place(to, 120); await until((t) => window.curbsidePage.next?.map === t && window.curbsidePage.next.state === 'ready', to); console.log('offline:', to, 'is ready');
      await place(to, -30); await until((t) => window.curbsidePage.map === t && !window.curbsidePage.switching, to); await new Promise((r) => setTimeout(r, 6000));
      console.log('RESULT offline over to', to, JSON.stringify(await ev(() => ({ map: window.curbsidePage.map, loop: window.curbsideDemo.loop.isRunning, how: window.curbsidePage.crossings.at(-1), coachwork: window.curbsideDemo.detail.coachwork, draws: window.curbsideDemo.pipeline.stats }))));
    }
    console.log('RESULT offline travel done'); process.exit(0);
  } });
EOF_FILE
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD $(du -sh dist-demo | cut -f1)"; }
main() { git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/ 2>/dev/null; true; }
npm run -s build:curbside > /tmp/r/b.out 2>&1 || tail -20 /tmp/r/b.out; ls -d dist-curbside; timeout 1800 node scripts/offline.mjs; echo "code $?"
