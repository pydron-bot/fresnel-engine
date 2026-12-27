set -e; npm run -s build:studio >/tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
node tools/editor/town-play-smoke.mjs --webgpu; node tools/editor/town-tools-smoke.mjs --webgpu; node tools/editor/town-smoke.mjs --draw
