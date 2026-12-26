cp /tmp/scratch/three188/play.mjs ./play188.mjs
timeout 1300 node play188.mjs webgpu r186
npm i --no-save --legacy-peer-deps three@0.188.0 @types/three@0.188.0 >/dev/null 2>&1; grep "\"version\"" node_modules/three/package.json
timeout 1300 node play188.mjs webgpu r188
