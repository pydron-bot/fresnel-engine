# Add a public export

[Try a frame in the starter](../../examples/gpu-starter/index.html)

Use the [import paths](../reference/import-paths.md) to pick an existing entry point. A name in a game’s local module is invisible to a user installing the package.

1. Decide whether you can support the name across releases. For a trial, export it through [the experimental entry point](../../src/experimental/index.ts). For a supported name, use the public module for its subject. Check [the standing rules](../../scripts/api/standing.mjs). A supported module can still contain experimental files.
2. Put the implementation in a source module. Document inputs, units, result, ownership and what happens on bad input. Export its public types too. Prefer a named re-export when a file has private helpers.
3. Add a test that imports the name through the chosen entry point. Check a normal case and a boundary. For a new runtime value make sure it exists in the built package as well as in the declarations.
4. Run the checks below from the repository root. Review the inventory diff. An unexpected removal or a change from supported to experimental needs [a compatibility review](../roadmap/compatibility.md).
5. [Write one page](write-a-guide.md) showing the public import. Give the reader a running example, a cost and a limit.

```sh
npm run typecheck
npm run api
node scripts/api/build.mjs --check
npm run docs:sync
npm test -- tests/apiSurface.test.ts tests/publicApiStable.test.ts tests/docsSite.test.ts
npm run build
npm run test:package
```

The inventory describes names. It cannot tell you that a callback now fires twice or a saved file has changed meaning. Keep a behavioural test for the promise you make. Adding a new package path also changes packaging and the import guide generator. The steps here cover an existing path.
