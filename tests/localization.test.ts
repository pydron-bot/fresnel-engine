import { it, expect } from 'vitest';
import {
  checkTextTable,
  language,
  importTextCsv,
  exportTextCsv,
  textIssues,
  type TextTable,
} from '../src/ui/localization';
import { moTextTable, sampleText, protectVietnamese } from '../examples/studio/languages/mo';
it('selects a language by region with a consistent fallback and literal replacement', () => {
  const t = sampleText();
  t.lines.greet = { vi: 'Hi {name}', en: 'Welcome {name}' };
  expect(language(t, 'en-GB').text('greet', { name: '$& {name}' })).toBe('Welcome $& {name}');
  expect(language(t, 'de').text('greet', { name: 'Ella' })).toBe('Hi Ella');
  expect(language(t, 'vi').font).toContain('Noto Sans');
  expect(language(t, 'en').text('lost')).toBe('[lost]');
});
it('formats counts with language-specific rules and UTC dates', () => {
  const t = sampleText();
  const en = language(t, 'en-US'),
    vi = language(t, 'vi-VN');
  expect(textIssues(t)).toEqual([]);
  expect(en.text('example.count', { count: 1 })).toBe('1 word');
  expect(en.text('example.count', { count: 12345 })).toBe('12,345 words');
  expect(vi.text('example.count', { count: 1 })).toBe('1 từ');
  expect(vi.text('example.count', { count: 12345 })).toBe('12.345 từ');
  expect(en.text('example.date', { day: new Date('2026-12-30T00:00:00Z') })).toBe('On Dec 30, 2026');
  expect(() => en.text('example.count')).toThrow();
  expect(() => en.text('example.date', { day: 'Friday' })).toThrow();
});
it('falls back using the language of the available plural message', () => {
  const d: TextTable = { locales: ['en', 'vi'], lines: { a: { en: { one: 'one', other: 'several' } } } };
  expect(language(d, 'vi').text('a', { count: 1 })).toBe('one');
  expect(textIssues(d, ['lost'])).toHaveLength(3);
});
it('detects empty lines, missing forms, and mismatched placeholders', () => {
  const t = sampleText();
  t.lines['example.count'].en = { other: 'words' };
  t.lines['example.date'].vi = ' ';
  expect(textIssues(t).map((x) => x.problem)).toEqual(
    expect.arrayContaining(['Missing one', 'Missing line', 'Check placeholders other {count:number}']),
  );
});
it('round trips quotes, commas, CRLF, decomposed text and spreadsheet prefixes', () => {
  for (const v of [' =1+1', "'literal", '=B3', '+123', '\ttext', 'hồng, “blue”\r\n"green"', ' <a> ']) {
    const t: TextTable = { locales: ['vi', 'en'], lines: { test: { vi: v, en: 'ok' } } };
    const csv = exportTextCsv(t);
    expect(importTextCsv('\uFEFF' + csv)).toEqual(t);
  }
  expect(exportTextCsv({ locales: ['en'], lines: { x: { en: '=1+1' } } })).toContain('"\'=1+1"');
  expect(exportTextCsv(importTextCsv(exportTextCsv(sampleText())))).toBe(exportTextCsv(sampleText()));
});
it.each([
  'wrong',
  'key,form,en\nline,,bad"',
  'key,form,en\nk,,"unfinished',
  'key,form,en\nk,,a\nk,,b',
  'key,form,en\nx,,a\nx,other,a',
  'key,form,en\n__proto__,,a',
  'key,form,en,EN',
  'key,form,en\na,other',
])('rejects invalid CSV %s', (s) => expect(() => importTextCsv(s)).toThrow());
it('keeps original Mơ spellings, IDs, draft marks, and parts untouched', () => {
  const d = {
    learnWords: [{ id: 'hong', vi: 'hồng', en: 'pink' }],
    lines: [{ id: 'ella_answer', vi: 'Con thương bà.', draft: true, parts: [{ vi: 'bà.', en: 'Grandma' }] }],
  };
  const original = structuredClone(d);
  const t = moTextTable(d);
  const next = importTextCsv(exportTextCsv(t));
  expect(next.lines['line.ella_answer.1'].vi).toBe('bà.');
  protectVietnamese(t, next);
  next.lines['word.hong'].vi = 'hồng';
  expect(() => protectVietnamese(t, next)).toThrow(/changed/);
  expect(d).toEqual(original);
  expect(() => checkTextTable({ locales: ['vi'], lines: { title: { en: 'extra' } } })).toThrow();
});
