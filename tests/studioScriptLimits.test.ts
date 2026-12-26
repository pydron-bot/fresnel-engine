import { expect, it } from 'vitest';
import { compile } from '../examples/studio/behavior/compiler';
import { values } from '../examples/studio/behavior/document';
import { tick } from '../examples/studio/behavior/runtime';

const script = (body: string, fields = '') =>
  'export const fields = {' + fields + '};\nexport function update(game: Game): void {\n' + body + '\n}';
function run(body: string) {
  return tick(
    { program: compile(script(body)), values: {}, name: 'Test', ref: 'one', revision: '1' },
    { time: 0, distance: 0, dt: 1 / 60, state: 0, keys: new Set() },
  );
}

// Compiler-only checks. The test runner never evaluates these expressions as JavaScript.
it.each([
  ['page', 'document'],
  ['global window', 'window'],
  ['storage', 'localStorage'],
  ['session storage', 'sessionStorage'],
  ['database', 'indexedDB'],
  ['network', 'fetch'],
  ['socket', 'WebSocket'],
  ['another instance', 'game.objects'],
  ['other data', 'fields.other.state'],
  ['constructor', 'game.say.constructor'],
  ['prototype', 'game.prototype'],
  ['inherited property', 'fields.__proto__'],
  ['error property', 'new Error("test").message'],
  ['exception stack', 'new Error("test").stack'],
  ['error as data', 'new Error("test")'],
  ['self call', 'update(game)'],
  ['nested self call', 'update('.repeat(120) + 'game' + ')'.repeat(120)],
  ['array literal', '[' + '0,'.repeat(7000) + ']'],
  ['array size', 'new Array(1000000)'],
  ['computed key', 'game["distance"]'],
])('keeps %s outside the expression language', (_, expr) => {
  expect(() => compile(script('const v = ' + expr + ';'))).toThrow(/^Line 3 · /);
});

it('accepts only plain field defaults and keeps errors one-way', () => {
  expect(() => compile(script('', 'get amount() { return 1; }'))).toThrow(/^Line 1 · /);
  expect(() => compile(script('try {} catch (problem) {}'))).toThrow(/^Line 3 · /);
  expect(() => run('throw new Error("Stop here");')).toThrow(/^Line 3 · Stop here$/);
});

it('ends a nested loop even if the inner body produces output, then runs the next update', () => {
  expect(() => run('while (true) {\nwhile (true) { game.turn(2); }\n}')).toThrow(/^Line 4 · Too many steps/);
  expect(run('game.turn(3);')).toEqual({ turn: 3, state: 0 });
});

it('limits literal, combined and displayed text independently', () => {
  const word = (length: number) => JSON.stringify('a'.repeat(length));
  expect(() => compile(script('game.say(' + word(161) + ');'))).toThrow(/^Line 3 · /);
  expect(run('game.say(' + word(160) + ' + ' + word(96) + ');').say).toBe('a'.repeat(160));
  expect(() => run('game.say(' + word(160) + ' + ' + word(97) + ');')).toThrow(/Text is too long/);
  expect(() => compile(script('game.say(' + word(16000) + ');'))).toThrow(/16,000/);
});

it.each(['\n', '\r', '\r\n', '\u2028', '\u2029'])(
  'counts TypeScript line breaks even inside comments (%#)',
  (sep) => {
    const source = (n: number) => script('/*' + sep.repeat(n) + '*/game.turn(1);');
    expect(compile(source(496)).code[0].line).toBe(499);
    expect(() => compile(source(497))).toThrow(/^Line 501 · /);
  },
);

it('keeps only the object’s own scalar settings, without asking a getter for a value', () => {
  const program = compile(script('game.say(fields.text);', 'text: "base", count: 1'));
  const words = Object.create({ text: 'elsewhere' });
  expect(values({ words }, program)).toEqual({});
  let reads = 0;
  Object.defineProperty(words, 'text', {
    get() {
      reads++;
      return 'other';
    },
  });
  expect(() => values({ words }, program)).toThrow(/text/);
  expect(reads).toBe(0);
  expect(() => values({ words: { text: 'x'.repeat(161) } }, program)).toThrow(/text/);
  expect(() => values({ numbers: { count: Infinity } }, program)).toThrow(/count/);
  expect(values({ words: { text: '' }, numbers: { count: 0 } }, program)).toEqual({ text: '', count: 0 });
});
