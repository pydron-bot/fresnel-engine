import { checkTextTable, type TextTable } from '../../../src/ui/localization';
interface Pair {
  vi: string;
  en: string;
}
interface Word extends Pair {
  id: string;
}
interface Dialogue {
  id: string;
  vi: string;
  parts: Pair[];
}
interface Words {
  learnWords: Word[];
  lines: Dialogue[];
}
const gloss: Record<string, string> = {
  grandma_beautiful: 'You are so beautiful.',
  grandma_loves_ella: 'Grandma loves you.',
  ella_answer: 'I love Grandma.',
};
/** Read only the teaching lexicon and dialogue. Never write to the game document. */
export function moTextTable(input: unknown): TextTable {
  const d = input as Words;
  if (!Array.isArray(d?.learnWords) || !Array.isArray(d.lines))
    throw Error('Choose game/UI/words.mo-words.json from Mơ.');
  const lines: TextTable['lines'] = Object.create(null);
  function add(key: string, vi: string, en: string) {
    if (Object.hasOwn(lines, key) || typeof vi !== 'string' || typeof en !== 'string')
      throw Error('Check Mơ entry ' + key);
    lines[key] = { vi, en };
  }
  for (const w of d.learnWords) add('word.' + w.id, w.vi, w.en);
  for (const line of d.lines) {
    const key = 'line.' + line.id;
    add(key, line.vi, Object.hasOwn(gloss, line.id) ? gloss[line.id] : '');
    line.parts.forEach((part, i) => add(key + '.' + (i + 1), part.vi, part.en));
  }
  const table = { locales: ['vi', 'en'], lines };
  checkTextTable(table);
  return table;
}
export function protectVietnamese(source: TextTable, incoming: TextTable) {
  for (const [key, line] of Object.entries(source.lines)) {
    if (line.vi !== incoming.lines[key]?.vi)
      throw Error('Vietnamese source changed or missing at ' + key + '. Original table kept.');
  }
}
export function sampleText(): TextTable {
  return {
    locales: ['vi', 'en'],
    lines: {
      'word.nuoc': { vi: 'nước', en: 'water' },
      'word.ba_grandma': { vi: 'bà', en: 'grandma' },
      'line.grandma_loves_ella': { vi: 'Bà thương con.', en: gloss.grandma_loves_ella },
      'line.ella_answer': { vi: 'Con thương bà.', en: gloss.ella_answer },
      'example.count': {
        vi: { other: '{count:number} từ' },
        en: { one: '{count:number} word', other: '{count:number} words' },
      },
      'example.date': { vi: 'Ngày {day:date}', en: 'On {day:date}' },
    },
  };
}
