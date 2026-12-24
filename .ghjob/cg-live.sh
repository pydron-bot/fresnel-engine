cd /home/runner/work/fresnel-engine/fresnel-engine
U=https://deeek.org/fresnel-engine/curbside/
node /tmp/scratch/skylight/fix/game/cg.mjs webgpu first $U live &
node /tmp/scratch/skylight/fix/game/cg.mjs webgl first $U live & wait
