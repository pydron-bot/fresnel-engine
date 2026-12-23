// Bake at authoring time so the phone only decodes a single mipmapped colour map.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { transform } from 'esbuild';

const output = new URL('../../examples/public/assets/curbside/materials/freight.webp', import.meta.url);
const src = readFileSync(new URL('./freightPaint.ts', import.meta.url), 'utf8');
const { code } = await transform(src, { loader: 'ts', format: 'iife', globalName: 'Art' });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: code });
  const data = await page.evaluate(() => Art.freightPaint().toDataURL('image/webp', 0.88));
  if (!data.startsWith('data:image/webp;base64,')) throw new Error('WebP encoder unavailable');
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  if (bytes.length > 245 * 1024) throw new Error('Freight texture over budget');
  if (process.argv.includes('--check')) {
    if (!bytes.equals(readFileSync(output))) throw new Error('Rebake freight.webp using the same fonts and Chromium');
  } else writeFileSync(output, bytes);
  console.log('freight.webp', bytes.length, 'bytes');
} finally {
  await browser.close();
}
