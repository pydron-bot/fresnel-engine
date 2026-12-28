# Write a documentation page

Start with what a reader can do at the end. Give the page one job. Choose `lesson` for a step on a shared project, `how-to` for one task, `explanation` for how a system works or `reference` for a complete list.

## Files and addresses

Add Markdown under `docs/start`, `docs/guides`, `docs/studio`, `docs/games`, `docs/engine` or `docs/reference`. Use one top heading. Add a page to the right group in [the contents](../site.json). Choose a unique lower-case `name` with hyphens. That becomes the public address. Set `file`, `title`, `text`, `kind` and `reader`. Use `code`, `studio`, `games` or `engine` for the reader.

Give a lesson or how-to a `live` list. Reuse the example key in the contents. For a new one, include the entry page, a small picture and a description of what it shows. A link on its own line to a registered live example becomes a card. For an alternate search term add an entry to `words`.

## Code blocks

Use published imports. Keep each block under 26 lines and each line at most 90 characters. A block must define what it uses or tell the reader what the setup provides.

| Mark | Check |
| --- | --- |
| `ts` | Compiles on its own |
| `ts with=scene` | Compiles with [the scene declarations](../../scripts/docs/setup/scene.ts) |
| `ts file=examples/frame-lab/main.ts#loop` | Copies the named region of a file checked by TypeScript |
| `ts in=examples/curbside-city` | Resolves imports from that folder |

Keep alt text on pictures. Use SVG for a drawing. A label should still be 14 pixels tall on a 360 pixel display. Raw HTML and drawing languages do not belong in Markdown.

## Before sharing

Run `npm run docs:sync` to update excerpts, quality tables and status. Run `npm run typecheck` and `npm test -- tests/docsSite.test.ts`. Read the page at `/docs/` under `npm run dev`. Run `npm run test:docs` for narrow screens, keyboard navigation, search, offline reading and code copying. An inline scene needs the complete built site. Test with `node scripts/docs/scene-smoke.mjs` after `npm run build:site`.

Check the result on a phone. Say which browser you tried. A simulated viewport does not measure device performance.
