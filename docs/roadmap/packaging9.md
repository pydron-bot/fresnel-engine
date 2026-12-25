# 9.0 release candidate · ESM declaration checks

Fresnel ships ECMAScript modules. The root package and nine exported subpaths support TypeScript consumers using `NodeNext` and `Bundler` resolution. The development build uses Three.js r186 and matching `@types/three`. Install Three.js alongside the engine and install its matching declarations as a development dependency in TypeScript projects.

## Verify a local package

Run these commands from a clean checkout with Node.js 24 and npm.

```sh
npm ci
npm run build
npm run test:package
```

The [consumer check](../../scripts/check-package.mjs) packs the completed library and installs the tarball in a fresh temporary directory. Run it after the build finishes so the tarball contains both JavaScript and declarations. It installs the versions of Three.js, its types and TypeScript recorded in the repository lockfile. If the npm cache is warm, set `npm_config_offline=true` to run without registry access. The command skips package lifecycle scripts and removes the temporary project on exit.

The test compiles strict TypeScript consumers with library checks enabled, once with `module: NodeNext` and once with `module: ESNext` and `moduleResolution: Bundler`. It then executes both outputs under Node. One consumer compares the engine version to the package version, runs a balance recovery trial and advances a crowd simulation. Two more are written from the [export list](../../scripts/api/api.json): one finds every value of all ten entry points at run time, the other imports every name as a type and must leave no import in its JavaScript. Finally Vite bundles them for production, all but the Node-only `/vite`, and the bundle runs by itself.

What may change between releases is in the [compatibility policy](compatibility.md). Rendering is covered by the [independent game check](external-game.md) and the browser checks in the [Bay guide](bay.md).

## Optional dependency

`@dimforge/rapier3d-deterministic-compat` is an optional peer. npm doesn't install it, no file of the package imports it, and no declaration mentions it. Only a game that wants [Rapier behind the physics interface](physics-world.md) installs it and hands it to `createRapierWorld`. The [physics tests](../../tests/physicsWorld.test.ts) keep it that way.

## Use the installed exports

For a Node ESM project, use a `.mts` file or set `"type": "module"` in the consuming package and use `module: NodeNext`. For Vite, use `module: ESNext` and `moduleResolution: Bundler`.

```ts
import { ENGINE_VERSION } from 'fresnel-engine';
import { createBalanceTrial } from 'fresnel-engine/characters';

const trial = createBalanceTrial('recover', 32, Math.PI / 2);
for (let i = 0; i < 180; i++) trial.update(1 / 60);
console.log(ENGINE_VERSION, trial.report().status);
```

The [declaration builder](../../scripts/build-declarations.mjs) reads `tsconfig.build.json`. During declaration emit, TypeScript resolves relative imports, re-exports and inferred import types against the source tree. A reference to a file gains `.js` and a reference to a directory gains `/index.js`. Bare package names stay intact. The compiler emits declaration maps alongside the rewritten declarations. Running plain `tsc -p tsconfig.build.json` bypasses this transform and can cause TS2834 or TS2835 in NodeNext consumers.
