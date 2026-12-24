cd /home/runner/work/fresnel-engine/fresnel-engine
time node scripts/curbside-touch.mjs; c=$?
node scripts/curbside-screens.mjs; c=$((c+$?))
node scripts/curbside-screens.mjs --query hand=left; c=$((c+$?))
node scripts/curbside-screens.mjs --query text=larger; c=$((c+$?))
exit $c
