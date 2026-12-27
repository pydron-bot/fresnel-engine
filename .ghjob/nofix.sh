sed -i '/installVertexArrayCleanup(renderer.backend)/d' src/webgpu/core/renderer.ts; npx vite build --config tools/editor/vite.config.ts >/dev/null 2>&1
node tools/editor/town-tools-smoke.mjs 2>&1 | tail -30; [ ${PIPESTATUS[0]} != 0 ]
