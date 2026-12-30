/**
 * Documentation snippet compilation & runtime verification (`tests/docsSnippets.test.ts`):
 *
 * Ensures every extracted code sample in `tests/docs/*.ts` referenced by `docs/GUIDE.md`
 * typechecks cleanly against the engine's published entrypoints (`fresnel-engine` and
 * `fresnel-engine/webgpu`) via `tsconfig.examples.json`.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { snippetStoryStateMachine } from './docs/uiAndStory';
import { snippetTierSizedPools, snippetBenchScenario } from './docs/perfAndBench';
import { snippetActiveRagdollBudget } from './docs/release6100';

const ROOT = process.cwd();
const DOCS_DIR = resolve(ROOT, 'tests/docs');

describe('Documentation code snippets (`tests/docs/*.ts`)', () => {
  it('typechecks every snippet file cleanly against tsconfig.examples.json', () => {
    const snippetFiles = readdirSync(DOCS_DIR)
      .filter((f) => f.endsWith('.ts'))
      .sort()
      .map((f) => resolve(DOCS_DIR, f));
    expect(snippetFiles.length).toBeGreaterThanOrEqual(4);

    const configPath = resolve(ROOT, 'tsconfig.examples.json');
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    expect(configFile.error).toBeUndefined();

    const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, ROOT);
    // Compile each release-guide block in place so relative file imports resolve as shown.
    const source = new Map<string, string>();
    for (const guide of [
      'garden',
      'moon',
      'driving16',
      'step17',
      'reach18',
      'crowd19',
      'studio20',
      'stream21',
      'sync22',
      'frame23',
      'release9',
      'physics-world',
      'navigation',
      'components',
      'replication',
      'fracture',
      'flocks',
      'faces',
      'ropes',
      'cloth',
      'open-water',
      'liquids',
      'baked-light',
    ]) {
      const path = resolve(ROOT, 'docs/roadmap', guide + '.md');
      const blocks = [...readFileSync(path, 'utf8').matchAll(/^```ts\r?\n([\s\S]+?)^```/gm)];
      expect(blocks.length, guide).toBeGreaterThan(0);
      blocks.forEach((block, i) => source.set(path + '.' + (i + 1) + '.ts', block[1]));
    }
    const host = ts.createCompilerHost(parsed.options);
    const read = host.readFile;
    host.readFile = (file) => source.get(file) ?? read(file);
    snippetFiles.push(...source.keys());
    const program = ts.createProgram(snippetFiles, parsed.options, host);

    // Only the snippets: the engine they import has its own typecheck, and checking all of it here takes most of the limit.
    const diagnostics = snippetFiles.flatMap((name) => {
      const file = program.getSourceFile(name);
      expect(file, name).toBeDefined();
      return ts.getPreEmitDiagnostics(program, file).filter((d) => d.file === file);
    });

    if (diagnostics.length > 0) {
      const formatted = diagnostics.map((d) => {
        const pos = d.file!.getLineAndCharacterOfPosition(d.start ?? 0);
        const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
        return `${d.file!.fileName}:${pos.line + 1}:${pos.character + 1} - TS${d.code}: ${msg}`;
      });
      throw new Error(`Docs snippet typecheck failed:\n${formatted.join('\n')}`);
    }
    expect(diagnostics).toHaveLength(0);
  }, 30_000);

  it('executes pure-logic documentation snippets without error', () => {
    const story = snippetStoryStateMachine();
    expect(story.nightActive).toBe(true);
    expect(story.nextMain?.job.id).toBe('j1');

    const pools = snippetTierSizedPools();
    expect(pools.maxCars).toBe(62);

    const bench = snippetBenchScenario();
    expect(bench.ring.count).toBe(1);
    expect(bench.runner).toBeDefined();

    const rag = snippetActiveRagdollBudget('phone');
    expect(rag.maxActive).toBe(2);
    expect(rag.playerActive).toBe(true);
    expect(rag.pedActive).toBe(true);
    expect(rag.activeCount).toBe(2);
  });
});
