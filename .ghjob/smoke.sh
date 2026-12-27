npm run build > /dev/null && npx vite build > /tmp/demo.log 2>&1 || { tail -20 /tmp/demo.log; exit 1; }
node scripts/smoke.mjs --backend=both --only=first-game --seconds=6 --viewport=640x360 --shots=shots; R=$?
for f in shots/*.png; do echo "@@pic $f"; base64 -w0 $f; echo; echo "@@end"; done
exit $R
