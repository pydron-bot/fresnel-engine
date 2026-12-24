mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
[ ! -f examples/tethered/index.html ] || npm run build:tether 2>&1 | tail -3
echo "--- mouse"; node scripts/zz/tac.mjs || true
echo "--- touch"; node scripts/zz/tac.mjs --touch || true
