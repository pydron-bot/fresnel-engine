mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
[ ! -f examples/tethered/index.html ] || npm run build:tether 2>&1 | tail -3
echo "--- frontier mouse"; node scripts/zz/frontier.mjs || true
echo "--- frontier touch"; node scripts/zz/frontier.mjs --touch || true
