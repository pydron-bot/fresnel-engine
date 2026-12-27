sed -e "s|^  assert.equal(end.catalog, baseline.catalog.*|  console.log('SERIES baseline', baseline.catalog, baseline.geometries, baseline.textures, 'laps', samples.map((s) => [s.home.catalog, s.home.geometries, s.home.textures, s.home.heapMiB].join('/')).join(' '));|" -e "s|^  assert.equal(end.geometries, baseline.*||" -e "s|^  assert.equal(end.textures, baseline.*||" tools/editor/world-models-smoke.mjs > tools/editor/laps-tmp.mjs
rm -f stop; for i in 1 2 3 4 5 6; do (while [ ! -f stop ]; do :; done) & done
timeout 300 node tools/editor/laps-tmp.mjs > /dev/null 2>&1; echo "first run only warms the cache"
for i in 1 2; do MODELS_LAPS=16 timeout 1500 node tools/editor/laps-tmp.mjs > l.out 2>&1; echo "exit $?"; grep SERIES l.out; tail -3 l.out | cut -c1-300; done; touch stop
