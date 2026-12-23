cd /home/runner/work/fresnel-engine/fresnel-engine && git log -1 --format=%s HEAD^ && cat /tmp/scratch/ghjob-try/in.txt
timeout 55 node scripts/offline-update.mjs | tee /tmp/scratch/ghjob-try/out.log
