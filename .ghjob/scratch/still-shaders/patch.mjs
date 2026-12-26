// Puts the hook into a copy of travel-probe.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('scripts/travel-probe.mjs', 'utf8');
const put = (a, b) => { if (!s.includes(a)) throw new Error('not found: ' + a); s = s.replace(a, () => b); };
put('  await page.addInitScript(watch);', "  await page.addInitScript({ path: args.hook });\n  await page.addInitScript(watch);");
put('  if (args.trace) writeFileSync(', "  if (args.shade) writeFileSync(args.shade, (await tab?.evaluate(() => JSON.stringify(window.__sh)).catch((e) => JSON.stringify({ error: String(e) }))) ?? '{}');\n  if (args.trace) writeFileSync(");
writeFileSync('scripts/shade-probe.mjs', s);
