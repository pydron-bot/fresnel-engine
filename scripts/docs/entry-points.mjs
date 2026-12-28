/**
 * docs/reference/import-paths.md, made from the exports of package.json and from scripts/api/api.json.
 * Only the sentence about each path is kept by hand, here.
 *
 *   node scripts/docs/entry-points.mjs          writes the page
 *   node scripts/docs/entry-points.mjs --check  fails when it would change (tests/docsEntryPoints.test.ts asks the same)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PAGE = 'docs/reference/import-paths.md';

// What each path is for: one sentence or two, and a line of code that takes something from it.
/** @type {Record<string, { text: string, names: string[] }>} */
export const PURPOSES = {
  'fresnel-engine': {
    text: 'Start here. The loop, input, camera, saves, terrain, weather, particles, walls and rays, sound, and parts for menus and a HUD.',
    names: ['EngineLoop', 'InputManager', 'CollisionWorld'],
  },
  'fresnel-engine/webgpu': {
    text: 'Everything that draws: the renderer, the sky, quality settings, effects, water, plants and materials.',
    names: ['GamePipeline', 'GameSky'],
  },
  'fresnel-engine/characters': {
    text: 'People: a body with bones, walking, falling over, and a crowd in few draws.',
    names: ['CharacterActor'],
  },
  'fresnel-engine/vehicles': {
    text: 'Cars, motorcycles and boats, with damage, engine sound and a driver that finds its own way.',
    names: ['VehicleActor', 'BoatActor'],
  },
  'fresnel-engine/urban': {
    text: 'Towns: roads, sidewalks, traffic, people on foot, street furniture, a radar and a map.',
    names: ['RoadGraph', 'TrafficSystem'],
  },
  'fresnel-engine/combat': {
    text: 'Shots, blasts, health and shields.',
    names: ['PlayerHealth', 'resolveHitscan'],
  },
  'fresnel-engine/stylized': {
    text: 'Looks that are not realistic: outlines, banded light, a television picture, and voices without words.',
    names: ['applyBandedRimShader', 'BroadcastPost'],
  },
  'fresnel-engine/offline': {
    text: 'Runs in the page. The game starts without a network, updates itself and goes on the Home Screen.',
    names: ['installOffline'],
  },
  'fresnel-engine/vite': {
    text: 'Runs in Node, in your `vite.config.ts`, and never in the page. It writes the files that offline play needs.',
    names: ['offlineApp'],
  },
  'fresnel-engine/experimental': {
    text: 'New work: rigid bodies, animation, navigation, several players, worlds of tiles, Studio projects, and more.',
    names: ['createPhysicsWorld', 'Animator'],
  },
};

const list = (names) => names.map((name) => `\`${name}\``).join(', ');

/** The page's text. Throws when a path of the package has no sentence, or a sentence has no path. */
export function entryPointsPage(manifest, api, purposes = PURPOSES) {
  // A path to a file of data (the measured body) has nothing to import by name.
  const paths = Object.keys(manifest.exports)
    .filter((path) => path !== './package.json' && !/\.body$/.test(path))
    .map((path) => manifest.name + path.slice(1));
  for (const path of paths) if (!purposes[path]) throw new Error(`${path} has no sentence in scripts/docs/entry-points.mjs`);
  for (const [path, { names }] of Object.entries(purposes)) {
    if (!paths.includes(path)) throw new Error(`package.json no longer exports ${path}, but scripts/docs/entry-points.mjs has a sentence about it`);
    for (const name of names) if (!(name in { ...api.entries[path].supported, ...api.entries[path].experimental })) throw new Error(`${path} exports no ${name}`);
  }
  const count = (path) => [Object.keys(api.entries[path].supported).length, Object.keys(api.entries[path].experimental).length];
  const experimental = `${manifest.name}/experimental`;
  const early = Object.keys(purposes).filter((path) => path !== experimental && count(path)[1]);
  const rows = Object.keys(purposes).map((path) => {
    const [supported, unsure] = count(path);
    return `| \`${path}\` | ${supported.toLocaleString('en-US')} | ${unsure.toLocaleString('en-US')} |`;
  });
  const imports = (path) => `import { ${purposes[path].names.join(', ')} } from '${path}';`;
  const code = Object.keys(purposes).filter((path) => path !== `${manifest.name}/vite` && path !== experimental).map(imports);
  const three = manifest.peerDependencies.three.replace('>=', '');

  return `# Import paths and what is promised

<!-- Made by scripts/docs/entry-points.mjs. Change the sentences there, then run npm run docs:sync. -->

The engine is one package with ${paths.length} import paths. You take each name from the path it lives in. A bundler such as Vite leaves the rest out of your game.

\`\`\`ts
${code.join('\n')}
\`\`\`

Two are missing there on purpose. \`${manifest.name}/vite\` belongs in \`vite.config.ts\`, and names from \`${experimental}\` may change in any release.

## What each path is for

${Object.entries(purposes).map(([path, { text }]) => `- **\`${path}\`** ${text}`).join('\n')}

There is no way into a file behind these paths. An import such as \`${manifest.name}/dist/core/loop\` fails, so a file can move without breaking your game.

## How many names, and how sure

Counted from the [export list](../../scripts/api/api.json) that ships with the package. Types count too.

| Import path | Supported | Experimental |
| --- | --- | --- |
${rows.join('\n')}

**Supported** means that the name stays. Before it goes, a release marks it deprecated and says what to use instead. It then keeps working until the next major version. A test fails when a supported name disappears without that notice.

**Experimental** means that the name may change or go in any release, without notice. You can build a game on it. Keep the engine's version fixed when you do, and read the release notes before you move.

Everything in \`${experimental}\` is experimental. So are some names in ${early.length} other paths: ${list(early)}. The [API reference](../../examples/learn/index.html) marks each of them, and [\`standing.mjs\`](../../scripts/api/standing.mjs) says why.

## What the promise does not cover

- **Parameters and members.** The test knows names and what kind of thing each is. A changed parameter is meant to be treated like a removal, but no test sees it.
- **The look of a picture, and its cost.** Both change as the renderer gets better.
- **Release candidates.** Until 9.0.0, a candidate may remove what an earlier candidate deprecated.

[Compatibility](../roadmap/compatibility.md) has the whole policy, for saved files too.

## three.js comes from you

\`three\` is a peer dependency: your project installs it, version ${three} or newer. Newer ones are not all tested. The engine is built and tested with the exact version in its lockfile, ${api.three}.

In code that draws, import from \`three/webgpu\` and \`three/tsl\`. Add-ons that import plain \`three\` still work beside them, because both share one core. Do not make \`three\` an alias of \`three/webgpu\`.

## If an import fails

| Message | What to do |
| --- | --- |
| \`has no exported member\` | The name lives in another path. Search for it in the API reference. |
| \`Cannot find module\`, for a path above | Set \`"moduleResolution": "Bundler"\` or \`"NodeNext"\` in \`tsconfig.json\`. |
| \`No "exports" main defined\` | Something calls \`require\`. The package has only ES modules, so use \`import\`. |
| \`is not defined by "exports"\` | The import goes to a file inside the package. Use one of the paths above. |
| \`Multiple instances of Three.js\` | Two copies of three are installed. \`npm ls three\` shows who brings the second. |
`;
}

export function makePage(root = fileURLToPath(new URL('../../', import.meta.url))) {
  const json = (path) => JSON.parse(readFileSync(root + path, 'utf8'));
  return entryPointsPage(json('package.json'), { ...json('scripts/api/api.json'), three: json('package-lock.json').packages['node_modules/three'].version });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const page = makePage(root);
  if (process.argv.includes('--check')) {
    if (readFileSync(root + PAGE, 'utf8') !== page) {
      console.error(`${PAGE} is out of date: run npm run docs:sync`);
      process.exit(1);
    }
  } else if (readFileSync(root + PAGE, 'utf8') !== page) {
    writeFileSync(root + PAGE, page);
    console.log('Wrote ' + PAGE);
  }
}
