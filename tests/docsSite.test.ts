/**
 * The documentation site: docs/site.json, the pages it lists, and the code in them. A mistake is named by its page and
 * line. `npm run docs:sync` mends copied code and statuses. `npm run test:docs` reads the built pages in a browser.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { Marked } from 'marked';
import { beforeAll, describe, expect, it } from 'vitest';
import { blocksOf, compile, excerpt, importsOf, readMarks, statusOf, syncBlocks } from '../scripts/docs/blocks.mjs';
import { exampleOf, KINDS, readPages, readSite } from '../scripts/docs/build.mjs';
import { headingId, pagesOf, resolveLink } from '../scripts/docs/links.mjs';
import { headingsOf } from '../scripts/docs/markdown.mjs';

const read = (path: string): string => readFileSync(path, 'utf8');
const site = readSite();
const api = JSON.parse(read('scripts/api/api.json'));
type Page = { file: string; name: string; title: string; text: string; kind: string; reader: string; status?: string; live?: string[]; studio?: string };
const pages: Page[] = pagesOf(site);
const listed: Page[] = site.sections.flatMap((section: { groups: { pages: Page[] }[] }) => section.groups.flatMap((group) => group.pages));

/** tests/docsSnippets.test.ts compiles the plain blocks of these, and would pass over a marked one. */
const PINNED = ['garden', 'moon', 'driving16', 'step17', 'reach18', 'crowd19', 'studio20', 'stream21', 'sync22', 'frame23', 'release9', 'physics-world', 'navigation', 'components', 'replication', 'fracture'];
/** Folders made for the site: a page there that the menu doesn't list is lost. */
const SITE_FOLDERS = ['start', 'guides', 'studio', 'games', 'engine', 'reference'];
/** Blocks nothing compiles. The number may only fall. */
const NOT_COMPILED = 6;

function markdownIn(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'archive' ? [] : markdownIn(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}

describe('documentation: the list of pages', () => {
  it('has every page with what the reader needs, once', () => {
    for (const page of pages) {
      expect(existsSync(page.file), page.file).toBe(true);
      expect(page.name, page.file).toMatch(/^[a-z\d]+(-[a-z\d]+)*$/);
      expect(Object.keys(KINDS), page.file).toContain(page.kind);
      expect(['code', 'studio', 'games', 'engine'], page.file).toContain(page.reader);
      expect(page.title.length, page.title).toBeLessThanOrEqual(45);
      expect(page.text, page.file).toMatch(/^[A-Z].{15,110}\.$/);
      if (page.kind === 'lesson' || page.kind === 'how-to') expect(page.live?.length, page.file + ' needs a live example').toBeGreaterThan(0);
    }
    for (const field of ['name', 'file', 'title'] as const) {
      const all = pages.map((page) => page[field]);
      expect(all.filter((one, i) => all.indexOf(one) !== i), field).toEqual([]);
    }
  });

  it('misses no page of its own folders', () => {
    const files = new Set(listed.map((page) => page.file));
    expect(SITE_FOLDERS.flatMap((folder) => markdownIn('docs/' + folder)).filter((file) => !files.has(file))).toEqual([]);
  });

  it('says what a page’s imports say about its names', () => {
    for (const page of pages) expect(page.status, `${page.file}: run npm run docs:sync`).toBe(statusOf(importsOf(blocksOf(read(page.file), page.file)), api));
  });

  it('answers other words for a thing with pages and exports that exist', () => {
    const names = new Set(Object.values(api.entries as Record<string, Record<string, object>>).flatMap((entry) => Object.values(entry).flatMap((all) => Object.keys(all))));
    for (const { ask, names: itsNames, pages: itsPages } of site.words as { ask: string; names: string; pages: string }[]) {
      expect(ask).toMatch(/^[a-z]+( [a-z]+)*$/);
      for (const name of itsNames.split(' ').filter(Boolean)) expect(names, `${ask}: ${name}`).toContain(name);
      for (const name of itsPages.split(' ')) expect(listed.map((page) => page.name), `${ask}: ${name}`).toContain(name);
    }
  });

  it('opens live pages that the site builds', () => {
    const built = read('vite.config.ts');
    const used = new Set([...pages.flatMap((page) => [...(page.live ?? []), page.studio ?? []].flat())]);
    for (const id of Object.keys(site.examples)) {
      expect(used, `nothing uses the example "${id}"`).toContain(id);
      const { path, title, text, alt, picture } = exampleOf(site, id);
      expect(existsSync(path), path).toBe(true);
      expect(existsSync(picture), picture).toBe(true);
      expect(statSync(picture).size, picture).toBeLessThan(130_000);
      for (const words of [title, text, alt]) expect(words, id).toBeTruthy();
      if (path.startsWith('examples/')) expect(built, path).toMatch(new RegExp(`['"]${path}['"]`));
    }
  });
});

describe('documentation: the pages', () => {
  it('has no broken link, picture, mark, raw HTML or drawing code', () => {
    expect(readPages().pages.flatMap((page: { problems: string[] }) => page.problems)).toEqual([]);
  });

  it('keeps links true in every document, published or not', () => {
    const anchors = new Map<string, Set<string>>();
    const ids = (file: string): Set<string> => {
      if (!anchors.has(file)) anchors.set(file, new Set(headingsOf(read(file)).map((heading) => heading.id)));
      return anchors.get(file)!;
    };
    const reader = new Marked({ gfm: true });
    const broken: string[] = [];
    for (const file of [...markdownIn('docs'), 'README.md', 'external/storm-rescue/README.md'])
      reader.walkTokens(reader.lexer(read(file)), (token) => {
        if (token.type !== 'link' && token.type !== 'image') return;
        const { problem } = resolveLink(token.href, file, { site, anchors: ids });
        if (problem) broken.push(`${file}: ${problem}`);
      });
    expect(broken).toEqual([]);
  });

  it('names source files that exist', () => {
    const missing = pages.flatMap((page) =>
      [...read(page.file).matchAll(/`((?:src|examples|scripts|tests|docs|external)\/[\w./-]+\.(?:ts|mjs|json|html|css|md))`/g)]
        // From the repository, or from the folder of a game's own page.
        .filter(([, path]) => !existsSync(path) && !existsSync(posix.join(posix.dirname(page.file), path)))
        .map(([, path]) => `${page.file}: ${path}`),
    );
    expect(missing).toEqual([]);
  });
});

describe('documentation: the code', () => {
  let blocks: ReturnType<typeof blocksOf> = [];
  beforeAll(() => {
    blocks = pages.flatMap((page) => blocksOf(read(page.file), page.file));
  });

  it('type checks every TypeScript block against the published names', () => {
    expect(compile(blocks)).toEqual([]);
  }, 120_000);

  it('leaves few blocks unchecked, and says why', () => {
    const left = blocks.map((block) => readMarks(block.info)).filter((marks) => marks.nocheck !== undefined);
    expect(left.length).toBeLessThanOrEqual(NOT_COMPILED);
    for (const { nocheck } of left) expect(nocheck).toMatch(/\w+ \w+/);
  });

  it('shows named files as they are', () => {
    for (const page of pages) expect(syncBlocks(read(page.file), page.file), `${page.file}: run npm run docs:sync`).toBe(read(page.file));
  });

  it('keeps the blocks plain where another test compiles only plain ones', () => {
    for (const guide of PINNED) {
      const file = `docs/roadmap/${guide}.md`;
      expect(blocksOf(read(file), file).filter((block) => /^ts\s+\S/.test(block.info)).map((block) => `${file}:${block.line}`)).toEqual([]);
    }
  });
});

describe('documentation: the checks themselves', () => {
  const block = (info: string, code: string) => ({ file: 'docs/page.md', info, code, line: 10 });

  it('find a wrong import, a name that is not published and a private file, with page and line', () => {
    const found = compile([
      block('ts', "import { GameWorld } from 'fresnel-engine';\nimport { NoSuchName } from 'fresnel-engine';\nexport const world: GameWorld | NoSuchName = 1 as never;"),
      block('ts', "\nimport { EngineLoop } from '../src/core/loop';\nexport const loop = EngineLoop;"),
      block('ts with=scene', 'scene.add(new THREE.Group());\nscene.explode();'),
      block('ts nocheck: half a line', 'const = ;'),
      block('ts file=examples/frame-lab/main.ts#loop', 'copiedFrom(aFile);'),
      block('ts file=scripts/unread.ts', '1;'),
    ]);
    expect(found.some((line) => /^docs\/page\.md:11 .*NoSuchName/.test(line)), found.join('\n')).toBe(true);
    expect(found.some((line) => /^docs\/page\.md:11 imports \.\.\/src\/core\/loop/.test(line)), found.join('\n')).toBe(true);
    expect(found.some((line) => /^docs\/page\.md:11 .*explode/.test(line)), found.join('\n')).toBe(true);
    expect(found.filter((line) => /page\.md:10 /.test(line))).toEqual(['docs/page.md:10 copies scripts/unread.ts, which npm run typecheck does not read']);
  }, 60_000);

  it('find a link, a heading, a picture and HTML that are wrong', () => {
    const file = pages[0].file;
    const source = '# Title\n\nA [page](nowhere.md) and a [part](#missing).\n\n![](nothing.png)\n\n<div>raw</div>\n\n```mermaid\ngraph TD\n```\n\n```ts maybe\n1;\n```\n';
    const one = { ...site, sections: [{ id: 'x', title: 'X', groups: [{ pages: [pages[0]] }] }] };
    const problems: string[] = readPages(one, () => source).pages[0].problems;
    for (const expected of [/:3 .*nowhere\.md does not exist/, /:3 .*no heading #missing/, /:5 .*nothing\.png/, /:7 .*HTML/i, /:9 .*mermaid/, /:13 .*unknown mark/])
      expect(problems.some((line) => line.startsWith(file) && expected.test(line)), `${expected}\n${problems.join('\n')}`).toBe(true);
  });

  it('turn a link that stands alone into a card, and leave one in a sentence', () => {
    const one = { ...site, sections: [{ id: 'x', title: 'X', groups: [{ pages: [pages.find((page) => page.file === 'docs/roadmap/physics-world.md')] }] }] };
    const link = '[the playground](../../examples/features/physics/index.html)';
    const { html, problems } = readPages(one, () => `# Title\n\n${link}\n\nOpen ${link}.\n`).pages[0];
    expect(problems).toEqual([]);
    expect(html.match(/class="card" href="\.\.\/features\/physics\/index\.html"/g)).toHaveLength(1);
    expect(html).toContain('Open <a href="../features/physics/index.html">the playground</a>.');
  });

  it('link a name to the export, unless the page’s code calls it on an object of its own', () => {
    const one = { ...site, sections: [{ id: 'x', title: 'X', groups: [{ pages: [pages[0]] }] }] };
    const linked = (code: string) => readPages(one, () => `# Title\n\nCall \`setMaterial(id)\`.\n\n\`\`\`ts\n${code}\n\`\`\`\n`).pages[0].html.includes('#experimental/setMaterial"');
    expect(linked('1;')).toBe(true);
    expect(linked("tank.setMaterial('honey');")).toBe(false);
    expect(linked("import { setMaterial } from 'fresnel-engine/experimental';\nmesh.setMaterial(setMaterial);")).toBe(true);
  });

  it('copy a named part of a file into its block, and see when it has changed', () => {
    const files: Record<string, string> = { 'game.ts': 'const a = 1;\n// #region walk\n  walk(a);\n    run();\n// #endregion walk\n' };
    const page = 'Text\n\n```ts file=game.ts#walk\nwalk(1);\n```\n\nMore\n';
    const synced = syncBlocks(page, 'page.md', (path: string) => files[path]);
    expect(synced).toBe('Text\n\n```ts file=game.ts#walk\nwalk(a);\n  run();\n```\n\nMore\n');
    expect(syncBlocks(synced, 'page.md', (path: string) => files[path])).toBe(synced);
    for (const empty of ['', '\n']) expect(syncBlocks(page.replace('walk(1);\n', empty), 'page.md', (path: string) => files[path])).toBe(synced);
    expect(() => excerpt('game.ts#swim', (path: string) => files[path])).toThrow(/#region swim/);
  });

  it('give headings the ids that GitHub gives them', () => {
    const used = new Map();
    expect(['How it works', 'A & B, “quoted”', 'How it works', '`GamePipeline.render()`', 'Über 60 °C'].map((title) => headingId(title, used))).toEqual([
      'how-it-works',
      'a--b-quoted',
      'how-it-works-1',
      'gamepipelinerender',
      'über-60-c',
    ]);
  });
});
