npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgl --out=/tmp/vd
for f in /tmp/vd/*wet-night-webgl.webp /tmp/vd/*drive-webgl.webp; do [ -f $f ] || continue; echo "@@pic $(basename $f)"; base64 -w 900 $f; echo "@@end"; done
