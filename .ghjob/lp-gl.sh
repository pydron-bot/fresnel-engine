sed "s#w.car = a;#w.car = a; console.warn('TRY', round, a.archetype, open(a), pick().length, Math.round(performance.now()/1000));#; s#if (f.bySlot.some((key, slot) => keys#console.warn('SEEN', keys.length, f.drawn, JSON.stringify(keys.map((k) => w.strip[f.bySlot.indexOf(k)])), Math.round(performance.now()/1000)); if (f.bySlot.some((key, slot) => keys#; s#page.on('console', (m) => {#page.on('console', (m) => { if (/^(TRY|SEEN)/.test(m.text())) console.log(m.text());#" scripts/lens-flares.mjs > scripts/zz-lens-probe.mjs
export LENS_CACHE=/tmp/lc
timeout 1500 node scripts/zz-lens-probe.mjs city --only=${ONLY:-lights-out} 2>&1 | while read -r l; do echo "$(date +%M:%S) ${l:0:300}"; done
exit ${PIPESTATUS[0]}
