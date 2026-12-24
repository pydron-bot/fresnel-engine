// What keeps lost renderers alive: marks on each, a heap snapshot, shortest strong paths from the root.
import { loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const drawn = (page) => page.waitForFunction(() => { const t = window.__tether; return !t.recovery.active && !t.renderer.busy && !t.renderer.pipeline.failed && t.renderer.pipeline.renderer.info.frame > 2; });
await runChecks({ dist: 'dist-tether', size: { width: 393, height: 700 },
  async open({ page, base, backend, turn }) { await turn(393, 700); await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}`); await page.waitForFunction(() => window.__tether); },
  checks: { async leak(phone) {
    const { page, expected } = phone; expected.push(/lost|destroy/i);
    await page.tap('#deploy'); await drawn(page);
    for (let i = 0; i < 2; i++) {
      await page.evaluate((i) => {
        const r = window.__tether.renderer, p = r.pipeline, t = p.renderer;
        const mk = (n) => new (new Function(`return class LeakMark_${n}_${i} { constructor(){ this.z = 1; } }`)())();
        for (const [n, o] of Object.entries({ game: r, pipeline: p, three: t, backend: t.backend, scene: r.scene, canvas: t.domElement })) o.__leak = mk(n);
        sessionStorage.removeItem('tether.gpuRecovered');
      }, i);
      await page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);
      await page.waitForFunction(() => window.__tether.recovery.active, null, { polling: 50 }); await drawn(page); await page.waitForTimeout(500);
    }
    const c = await page.context().newCDPSession(page); const parts = []; c.on('HeapProfiler.addHeapSnapshotChunk', (e) => parts.push(e.chunk));
    await c.send('HeapProfiler.enable'); await c.send('HeapProfiler.collectGarbage'); await c.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    const s = JSON.parse(parts.join('')); const m = s.snapshot.meta; const NF = m.node_fields.length, EF = m.edge_fields.length;
    const nt = m.node_types[0], et = m.edge_types[0], N = s.nodes, E = s.edges, S = s.strings; const count = N.length / NF; const ec = m.node_fields.indexOf('edge_count');
    const first = new Uint32Array(count + 1); for (let i = 0, e = 0; i < count; i++) { first[i] = e; e += N[i * NF + ec]; first[i + 1] = e; }
    const par = new Int32Array(count).fill(-1), pe = new Int32Array(count); const q = [0]; par[0] = 0;
    for (let h = 0; h < q.length; h++) { const n = q[h]; for (let e = first[n]; e < first[n + 1]; e++) { if (et[E[e * EF]] === 'weak') continue; const to = E[e * EF + 2] / NF; if (par[to] === -1) { par[to] = n; pe[to] = e; q.push(to); } } }
    const name = (n) => `${S[N[n * NF + 1]].slice(0, 50)}`; let left = 0;
    for (let i = 0; i < count; i++) { if (nt[N[i * NF]] !== 'object' || !name(i).startsWith('LeakMark_') || par[i] < 0) continue; left++;
      const path = []; for (let n = i; n !== 0; n = par[n]) { const e = pe[n]; const ty = et[E[e * EF]]; path.push(`${ty === 'element' || ty === 'hidden' ? '[' + E[e * EF + 1] + ']' : '.' + S[E[e * EF + 1]].slice(0, 90)}=${name(n)}`); }
      console.log('\n' + name(i) + ':\n   ' + path.reverse().join('\n   ')); }
    console.log('left alive:', left);
  } } });
