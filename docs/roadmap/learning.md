# Fresnel Learn

Open **API reference** beside **Developer Guide** in the showcase. To make a game before studying the APIs, choose [First game · Gold Rush](first-release.md). The page and the test use the same Markdown file.

## Find the right import

1. Search for `GamePipeline`. Choose **core** and **Supported**. The package import, factory signature and limits come before the example. Open **Members** for the public methods and properties.
2. Search for `vehicle speed` with **vehicles** selected. Try **vehicleSpeed** for the magnitude of the velocity and **forwardSpeed** for signed travel. Look for the cornering example.
3. Clear filters and select **Experimental**. Search for `GameProject`. Project authoring is still experimental. Keep an exported copy before changing engine versions.

On a phone tap **← Reference** to return to your results. Press Enter in search to open the first match with a keyboard. A page address ending in `#core/GamePipeline` opens that entry directly. An export can appear under multiple import paths. The compatibility label belongs to the path. See [the compatibility policy](compatibility.md).

## Use it offline

Open the built page on HTTPS or localhost. Wait for **Saved offline**, disconnect, then open the tutorial or any entry point. Save the page address as a bookmark. An update finishes in the background and takes effect on the next visit. Browser storage can be cleared or evicted.

Only the reader, examples as text, and tutorial are stored. Running code still requires the dependencies on your machine. The game you build has its own offline installation.

## Run an example

Use Node 24. From a checkout run `npm ci`, `npm run build` and `npx playwright install chromium`. Follow the command under the example.

- **Browser example** — The [short programs](../../examples/learn/recipes) use public package imports. Each exported function runs in a fresh document. For one example, run `node scripts/learning/recipes.mjs corner play.ts`. It accelerates a sedan for a second, steers for half a second and reports speed and position. The full check also exercises the page’s own offline registration.
- **In a running test** — An excerpt comes with the source path, line and command for its whole test file. Run that command to include the fixtures. Some imports inside the engine’s tests use the original symbol name. Copy the public import at the top of the page for your own project.
- **Try in TypeScript** — Save the complete snippet in `example.mts` with Fresnel, TypeScript, Three.js and its types installed. Run the displayed compile and run command. Type-only imports disappear at runtime. A checked list of keys is useful for an inspector or a table. It describes part of a record and cannot validate a save file.

Shader examples distinguish constructing a graph from drawing a frame. They cannot establish visual quality, GPU timing, or memory headroom on a phone. The texture sampler and first-frame examples need a working browser renderer. Software Chromium suffices for the automated run.

## Build and verify

```sh
npm run build:learn
npm run preview
```

Open `/learn/` at the preview address. The standalone build writes only `dist-demo/learn/`. To build the surrounding showcase too, use `npm run build:site`. Local development via `npm run dev` generates the index on demand and stays online only.

After building the library and installing Chromium, run `npm run test:learning` and `npm test`. The first command rebuilds the reader, checks package imports, compiles and executes the small TypeScript samples, follows the tutorial in a temporary folder, runs the browser examples, and checks search, deep links and offline reading at phone and desktop sizes. The second runs the test files linked in the reference. The tutorial serves the exported game on localhost under `/trail/` and finishes a round offline. It requires Python 3 and never uploads files.

## Add an export

1. Update the [API manifest](../../scripts/api/api.json) through the normal compatibility process. Document units, ownership and important limits in the declaration’s JSDoc. Add a more specific constraint to [limits.mjs](../../scripts/learning/limits.mjs) when the wider module rule does not fit.
2. For a new supported function or class, add a direct, runnable call in a test or a small exported function in the recipes directory. A public static factory also works. Keep the example self-contained, return a JSON result, release resources and avoid unrelated startup code. A type annotation or an import alone does not count.
3. The [catalog](../../scripts/learning/catalog.mjs) resolves aliases with the TypeScript checker. It prefers a browser example to a test. Type and value examples come from [examples.mjs](../../scripts/learning/examples.mjs). Add a tailored example for a type that has no usable keys or literals.
4. Run the checks and inspect the built page. The lightweight index searches names, paths, status, kind, module and the opening description. Signatures, member comments and code load separately. Coverage means a runnable use was located. It does not prove all code paths, overloads or platform combinations work.
