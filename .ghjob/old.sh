npx vite --port 4312 --strictPort > /tmp/scratch/vite.log 2>&1 &
sleep 8; node scripts/phone672.mjs 2>&1 | tail -40; exit ${PIPESTATUS[0]}
