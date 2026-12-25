python3 - <<'P'
p='scripts/lens-flares.mjs'; s=open(p).read()
k="        if (!w.open) {\n"
assert k in s
s=s.replace(k,"        w.open = { free: [61.4, -11.21] };\n        w.prof = []; for (let z = -92; z <= -4; z += 1) w.prof.push([z, await look(61.4, z)].join(':'));\n"+k)
s=s.replace("    const files = [];","    console.log('PROF', await page.evaluate(() => window.__lens.prof?.join(' ')));\n    const files = [];")
open(p,'w').write(s)
P
node scripts/lens-flares.mjs city --tier=phone --only=sun
