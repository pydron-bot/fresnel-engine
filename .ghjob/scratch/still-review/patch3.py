s=open('scripts/review-probe.mjs').read()
i=s.index("          if (window.__draws) return;"); j=s.index("          requestAnimationFrame(tick);\n        });",i)
s=s[:i]+r'''          if (window.__draws) return; const L = (window.__draws = []); let last = null, n = 0, tri = 0, t0 = 0;
          for (const P of [GPURenderPassEncoder.prototype, GPURenderBundleEncoder.prototype]) for (const k of ['draw', 'drawIndexed']) { const o = P[k]; P[k] = function (c, i, ...a) { n++; tri += c / 3 * (i ?? 1); return o.call(this, c, i, ...a); }; }
          const tick = (t) => { requestAnimationFrame(tick); if (!window.curbsidePage) return; const e = L.at(-1); if (e && n) { e.n++; if (e.n <= 45) e.f.push(`${n}/${Math.round(tri / 1000)}k`); } n = tri = 0;
            if (window.curbsidePage.map !== last) { last = window.curbsidePage.map; L.push({ map: last, n: 0, f: [] }); } };
'''+s[j:]
open('scripts/review-probe.mjs','w').write(s)
