set -e
bash /tmp/scratch/boarding-review/setup.sh $PWD /tmp/scratch/boarding-review/real
case links-gpu in hands) node /tmp/scratch/boarding-review/hands.mjs;; links-gpu) node /tmp/scratch/boarding-review/links.mjs phone webgpu lanterns;; links-gl) node /tmp/scratch/boarding-review/links.mjs phone webgl light;; esac
