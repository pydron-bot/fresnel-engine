# Languages in Studio

Use one key in the game and give each language its own wording. The browser reads local files and downloads a new copy. Keep a copy before closing the tab.

## Ten minutes to try two languages

1. Run `npm run dev` and open `/studio/home.html` on the printed server. Choose **More editors → Languages**. The practice sheet opens without a game checkout.
2. Pick **example.count**, choose **en** for Preview and change Count from 1 to 1250. Expect “1 word” and “1,250 words”. Choose **vi**. Both numbers use the same form. Try **example.date** for today's UTC date.
3. Empty the English **one** field. Tap the issues button to find the gap. **Undo** restores that edit. Now try removing only the number placeholder to see the different warning.
4. Pick **line.grandma_loves_ella**. Switch the preview to English and write a long translation. Narrow the window. The panel grows down the page. Undo, then **Export CSV**.
5. In a UTF-8 text editor, add a row such as `door.open,,Mở cửa,Open the door` at the end. **Open file** and pick the new CSV. Search for **door** and switch languages. **Save JSON** downloads a game table.

[English plurals](studio-proof/languages-plurals.png) · [Vietnamese on a phone-sized screen](studio-proof/languages-vi.png)

## Review Mơ

In a fresh tab, open Mơ's `game/UI/words.mo-words.json`. This reads 14 teaching words, three dialogue lines and nine parts in the tested revision. The three full English sentences are proposed readings for a human to review. Existing word and part glosses come directly from the file.

Vietnamese fields become read-only. Keep this tab open when importing a returned translation. It rejects a changed or dropped original string, including a change to a combining mark. After a reload, open Mơ's source again **before** the returned file to establish the comparison. A CSV alone has no lock. The output is a separate text table. This workflow never writes Mơ's game file or changes its live dialogue.

## Game code

```ts
import { importTextCsv, language, fitTranslation, textIssues } from 'fresnel-engine/experimental';

const table = importTextCsv(`key,form,vi,en
words,one,,{count:number} word
words,other,{count:number} từ,{count:number} words
day,,Ngày {day:date},On {day:date}`);
const issues = textIssues(table, ['words', 'day']);
if (issues.length) throw Error(JSON.stringify(issues));
const t = language(table, 'en-US');
const caption = document.createElement('div');
document.body.append(caption);
fitTranslation(caption, t.locale, t.text('words', { count: 1250 }));
console.log(t.text('day', { day: new Date() }));
```

Reuse the formatter until the selected language or the table changes. The lookup tries a locale match, the same language, then the first column. Missing plural variants use **other**. Missing lines fall back to the first column, then display the key in brackets. The checker reports blank required forms even when playback can fall back. Supply all required keys to catch a row deleted in every language.

Use a blank form for plain lines. For plurals, repeat the key with the cardinal categories of each language. Pass a numeric `count`. Plain `{name}` slots take text. Numbers and UTC dates use Intl. Missing values keep the placeholder visible. The checker compares placeholder names and types against the first language's plain or **other** form. Keep the first language complete.

**Export CSV** quotes cells, doubles quotes and prefixes potential spreadsheet formulas and initial apostrophes with an apostrophe. Import reverses that convention. Import columns as text in spreadsheet software to avoid automatic number and date conversion. The UI accepts files up to 8 MiB, 20,000 keys and 48 languages. Search narrows the first 200 visible matches. Undo retains 40 edits per open table.

Font choices depend on installed fonts. The helper applies a fallback stack, automatic direction and wrapping to HTML. Give the containing layout room to grow. Fixed-size game canvases still need their own layout. Add keys and languages through the CSV header and rows. There is no automatic translation or project-wide string extraction.

## Repeat the checks

```sh
npx vitest run tests/localization.test.ts tests/hudLayout.test.ts
npx tsc -p tsconfig.examples.json
node scripts/studio-languages-smoke.mjs
# Include the original file check with a local checkout
node scripts/studio-languages-smoke.mjs /path/to/mo-game
```
