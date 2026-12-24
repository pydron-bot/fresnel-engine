sed -i 's/      play.view.update(dt);/      play.view.update(0);/' tools/editor/worldEditor.ts; git diff --stat; npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 8
node tools/editor/world-models-smoke.mjs > /tmp/scratch/m.log 2>&1; echo "with the clip stopped on purpose: exit $?"; grep -E 'AssertionError|rror:' /tmp/scratch/m.log | head -3
