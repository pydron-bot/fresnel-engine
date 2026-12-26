git checkout -q e60b7c6 -- src examples || exit 1
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
python3 - <<'P'
s=open('scripts/travel-probe.mjs').read()
a="      await sleep(4000);\n      const s = await state(page);\n"
assert a in s
s=s.replace(a,"      for (const w of [4, 8, 20, 30]) { await sleep(w * 1000); const x = (await state(page)).gpu; console.log(`LAP ${lap} +${w} s: ${x.geometries} geometries ${x.textures} textures ${x.mb} MB, texturesMB ${x.kinds.texturesSize} attributes ${x.kinds.attributes}`); }\n      const s = await state(page);\n")
open('scripts/lap-probe.mjs','w').write(s)
P
timeout 2900 node scripts/lap-probe.mjs --route=city,sterling,city --laps=3 --backend=webgpu > /tmp/t.out 2>&1; c=$?
grep "LAP\|problem\|rror\|grew\|Every\|left:" /tmp/t.out | cut -c1-400; exit 0
