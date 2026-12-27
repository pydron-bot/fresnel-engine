git checkout -q 03cbd3a8 -- tools/editor/music || exit 9
npm run build:studio 2>&1 | tail -2
cat > cut.mjs <<'X'
import { readFileSync, writeFileSync } from 'node:fs';
const k = +process.argv[2], p = 'tools/editor/music-controls-smoke.mjs', s = readFileSync(p, 'utf8');
const marks = ["// Leaving a field with a tap", "await click('#part-chords summary');", "await page.fill('#tempo', '81');", "// The step sequencer by keyboard", "// Text half typed", "await page.fill('#songSearch', 'bright works');"].map((m) => { const i = s.indexOf(m); if (i < 0) throw m; return i; });
writeFileSync('tools/editor/cut.mjs', s.slice(0, marks[0]) + '\n' + s.slice(marks[k], marks[k + 1]) + '\nconsole.log("PASSED HERE"); process.exit(0);\n' + s.slice(marks[5]));
X
for k in 0 1 2 3 4; do node cut.mjs $k && echo "== check $k on the author's version" && node tools/editor/cut.mjs 2>&1 | grep -E "Error|PASSED" | head -3; done
