npx playwright install --with-deps webkit >/tmp/wk.log 2>&1 || tail -5 /tmp/wk.log; timeout 1500 node /tmp/scratch/palm/go.mjs webkit webgl play city,sterling,palmera
