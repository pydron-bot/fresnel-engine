import { readFileSync, writeFileSync } from 'node:fs';
const p = 'scripts/curbside-sound.mjs'; let s = readFileSync(p, 'utf8'); const a = '  await test.tap();\n'; if (s.split(a).length !== 2) throw new Error('script changed');
s = s.replace(a, a + "  for (const ms of [30, 150, 300, 600, 900]) { await page.waitForTimeout(ms); console.log('TEXT', await test.textContent(), JSON.stringify(await levels())); }\n  await test.tap();\n");
writeFileSync(p, s);
