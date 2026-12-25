python3 /tmp/scratch/sticks/mkprobe.py
for i in 1 2; do node tools/editor/zz-probe.mjs 2>&1 | tail -4; done
(node -e 'for(;;);' & node -e 'for(;;);' & node -e 'for(;;);' & node -e 'for(;;);' & node tools/editor/zz-probe.mjs 2>&1 | tail -4; kill $(jobs -p))
