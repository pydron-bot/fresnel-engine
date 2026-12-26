set -o pipefail
python3 - <<'P'
s=open('scripts/travel-probe.mjs').read()
a="  await page.addInitScript(watch);\n"
assert a in s
s=s.replace(a,a+"  await page.addInitScript({ path: '/tmp/scratch/still-town/count.js' });\n")
b="  await sleep(1500);\n  const cdp ="
assert b in s
s=s.replace(b,"  await sleep(4000);\n  await page.evaluate(() => (window.__cnt.on = true));\n  const cdp =")
c="      onRoute++;\n"
assert c in s
s=s.replace("const t0 = Date.now();","const t0 = Date.now();")
s=s.replace(c,c+"      await sleep(Number(args.after ?? 0) * 1000);\n"+"      writeFileSync(`/tmp/scratch/frames-${onRoute}.jsonx`, await page.evaluate(() => { const c = window.__cnt; const j = JSON.stringify({ frames: c.frames, steps: c.steps, bursts: c.bursts, marks: c.marks, copies: c.copies }); c.frames.length = 0; return j; }));\n")
# keep what there is when a leg fails
d="} finally {\n  if (args.trace)"
assert d in s
s=s.replace(d,"} finally {\n  try { writeFileSync('/tmp/scratch/frames-last.jsonx', await tab?.evaluate(() => JSON.stringify({ frames: window.__cnt.frames, steps: window.__cnt.steps, bursts: window.__cnt.bursts, marks: window.__cnt.marks, copies: window.__cnt.copies }))); } catch (e) { console.error(e.message); }\n  if (args.trace)")
open('scripts/still-probe.mjs','w').write(s)
P
