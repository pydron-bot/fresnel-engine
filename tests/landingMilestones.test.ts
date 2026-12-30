import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { ENGINE_VERSION } from '../src/version';

it("the milestones page's first milestone is the current release, with none skipped", () => {
  const html = readFileSync(resolve(__dirname, '../examples/milestones/index.html'), 'utf8');
  const shown = [...html.matchAll(/<li><span>9\.0 RC(\d+)<\/span>/g)].map((m) => Number(m[1]));
  const current = Number(ENGINE_VERSION.match(/^9\.0\.0-rc\.(\d+)$/)?.[1]);
  expect(shown[0]).toBe(current);
  const recent = shown.filter((rc) => rc >= 39);
  expect(recent).toEqual(recent.map((_, i) => current - i));
  expect(recent.at(-1)).toBe(39);
});
