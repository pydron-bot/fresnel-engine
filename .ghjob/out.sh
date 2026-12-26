npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/examples/curbside-city --emptyOutDir 2>&1 | tail -1
python3 - <<'P'
s=open('scripts/curbside-player.mjs').read()
i=s.index("return ['compact'"); j=s.index("];",i)
s=s[:i]+"return Array(120).fill('police'"+")"+s[j+1:]
a="    // Somebody a car ran over in the meantime gets up first.\n"
assert s.count(a)==1
s=s.replace(a,"    { const b = await page.evaluate(() => { const d = window.curbsideDemo, s = window.P.settled(); return s.off > 0.02 || s.falls || s.state === 'led' ? { ...s, at: d.player.renderPosition, body: [d.playerBody.character.x, d.playerBody.character.y, d.playerBody.character.z], driven: d.playerBody.character.driven } : null; }); if (b) console.log('ODD', what, JSON.stringify(b)); }\n"+a)
s=s.replace("if ((await settled(`${arch}: out`)).foot !== true) continue;","if ((await settled(`${arch}: out`)).foot !== true) continue; continue;")
s=s.replace("used.length","99")
open('scripts/tmp-out.mjs','w').write(s)
P
grep -n "Array(120)" scripts/tmp-out.mjs | cut -c1-80
timeout 1500 node scripts/tmp-out.mjs --map=lowkey 2>&1 | cut -c1-1500 | tail -60
