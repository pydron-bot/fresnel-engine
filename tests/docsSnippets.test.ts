/**
 * Documentation snippet compilation & runtime verification (`tests/docsSnippets.test.ts`):
 *
 * Ensures every extracted code sample in `tests/docs/*.ts` referenced by `docs/GUIDE.md`
 * typechecks cleanly against the engine's published entrypoints (`fresnel-engine` and
 * `fresnel-engine/webgpu`) via `tsconfig.examples.json`.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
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
    const program = ts.createProgram(snippetFiles, {
      ...parsed.options,
      noEmit: true,
    });

    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file && snippetFiles.includes(resolve(d.file.fileName)));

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
