// Where each profiled function comes from: its class (from the bundle) and its source file (from the source map).
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const req = createRequire(join(process.env.REPO, 'package.json'));
const { decode } = req('@jridgewell/sourcemap-codec');
const { parseAst } = await import(pathToFileURL(join(process.env.REPO, 'node_modules/rollup/dist/es/parseAst.js')));
const [dist, ...files] = process.argv.slice(2);
const cache = new Map();
function chunk(name) {
  if (cache.has(name)) return cache.get(name);
  let c = null;
  try {
    const code = readFileSync(join(dist, 'assets', name), 'utf8');
    const map = JSON.parse(readFileSync(join(dist, 'assets', `${name}.map`), 'utf8'));
    const starts = [0]; for (let i = 0; i < code.length; i++) if (code[i] === '\n') starts.push(i + 1);
    const spans = [];
    const walk = (n, cls) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { for (const x of n) walk(x, cls); return; }
      if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') { const name = n.id?.name ?? cls; spans.push([n.start, n.end, name]); cls = name; }
      for (const k in n) if (k !== 'type' && typeof n[k] === 'object') walk(n[k], n.type === 'VariableDeclarator' && k === 'init' ? n.id?.name ?? cls : cls);
    };
    walk(parseAst(code).body, null);
    spans.sort((a, b) => a[0] - b[0]);
    c = { starts, spans, lines: decode(map.mappings), sources: map.sources };
  } catch (e) { console.log('names:', name, e.message); }
  cache.set(name, c); return c;
}
for (const f of files) {
  const raw = JSON.parse(gunzipSync(readFileSync(f)));
  raw.profile.F = raw.profile.F.map(([fn, file, line, col]) => {
    const c = file.endsWith('.js') ? chunk(file) : null;
    if (!c) return [fn, file, line, col, null, null, 0];
    const at = c.starts[line] + col;
    let cls = null; for (const [a, b, n] of c.spans) { if (a > at) break; if (b >= at) cls = n; }
    const segs = c.lines[line] ?? []; let best = null; for (const s of segs) { if (s.length > 1 && (best === null || s[0] <= col)) best = s; }
    return [fn, file, line, col, cls, best ? c.sources[best[1]].replace(/^(\.\.\/)+/, '') : null, best ? best[2] + 1 : 0];
  });
  writeFileSync(f, gzipSync(JSON.stringify(raw), { level: 9 }));
}
