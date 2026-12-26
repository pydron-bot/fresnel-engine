export LENS_CACHE=/tmp/lc; for v in old new none; do timeout 1100 node /tmp/scratch/rc80/looks/gh/bridge.mjs $v webgpu high /tmp/pics; done; node /tmp/scratch/rc80/looks/gh/pack.mjs /tmp/pics
