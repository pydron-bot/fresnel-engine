. /tmp/scratch/still-review/b.sh
timeout 900 node scripts/review-probe.mjs --route=city,sterling --backend=webgpu --losemid=0.5 --loseover --verbose > /tmp/t.out 2>&1; grep -v "console \(log\|info\|debug\)\]" /tmp/t.out | cut -c1-500 | head -60; echo ==gl
timeout 900 node scripts/review-probe.mjs --route=city,sterling --backend=webgl --losemid=0.5 --loseover --verbose > /tmp/t.out 2>&1; grep -v "console \(log\|info\|debug\)\]" /tmp/t.out | cut -c1-500 | head -60; exit 0
