npm run build:site > /tmp/b.out 2>&1 || tail -20 /tmp/b.out
npm run test:visual -- --backend=webgpu --only=tether 2>&1 | tail -5
for f in visual-diffs/*tether*.png; do echo "PIC $(basename $f) $(base64 -w0 $f)"; done
