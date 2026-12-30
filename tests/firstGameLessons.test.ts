/**
 * The seven lessons of Night Round and its ten step files: a reader who puts the code of the lessons into `main.ts`, one
 * block after another, has the step files at the end. The lessons say in words where each block goes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blocksOf, readMarks } from '../scripts/docs/blocks.mjs';
import { STEPS, stepText } from '../scripts/first-game.mjs';

const steps = 'examples/first-game/steps/';
const LESSONS: Record<string, number[]> = { '1-ground': [1, 2], '2-walk': [3], '3-goal': [4, 5, 6], '4-car': [7, 8], '5-sound': [9], '6-phone': [10] };
/** The first line names the step. Nobody types it. */
const linesOf = (text: string): string[] => text.split('\n').slice(1).filter((line) => line.trim());

/** The parts between `// #region` and `// #endregion`, and the lines outside them. */
function partsOf(file: string): { names: string[]; rest: string[] } {
  const names: string[] = [], rest: string[] = [];
  let open = '';
  for (const line of linesOf(readFileSync(steps + file, 'utf8'))) {
    const [, end, name] = /^\s*\/\/ #(end)?region (\w+)$/.exec(line) ?? [];
    if (!name) {
      if (!open) rest.push(line);
    } else if (end) {
      expect(open, `${file}: #endregion ${name}`).toBe(name);
      open = '';
    } else {
      expect(open, `${file}: #region ${name} inside another`).toBe('');
      names.push((open = name));
    }
  }
  expect(open, file).toBe('');
  return { names, rest };
}

describe('Night Round, the first game', () => {
  it('has a lesson for every step', () => {
    expect(Object.values(LESSONS).flat()).toEqual(STEPS.map((_, i) => i + 1));
  });

  it.each(Object.entries(LESSONS))('lesson %s shows every new part of its steps, in blocks a phone can read', (lesson, numbers) => {
    const page = `docs/start/first-game/${lesson}.md`;
    const shown = blocksOf(readFileSync(page, 'utf8'), page).map(({ info }) => readMarks(info).file).filter((file) => file?.startsWith(steps));
    expect(shown.sort()).toEqual(numbers.flatMap((n) => partsOf(STEPS[n - 1]).names.map((name) => `${steps}${STEPS[n - 1]}#${name}`)).sort());
    for (const n of numbers) for (const line of linesOf(stepText(STEPS[n - 1]))) expect(line.length, `${STEPS[n - 1]}: ${line}`).toBeLessThanOrEqual(78);
  });

  it('changes nothing between two steps that no lesson shows', () => {
    STEPS.forEach((file, i) => {
      const before = i ? linesOf(stepText(STEPS[i - 1])) : [];
      let at = 0;
      for (const line of partsOf(file).rest) {
        at = before.indexOf(line, at) + 1;
        expect(at, `${file}: "${line.trim()}" is new and in no #region`).toBeGreaterThan(0);
      }
    });
  });
});
