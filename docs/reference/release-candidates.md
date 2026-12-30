# Move between 9.0 release candidates

A release candidate can remove a name deprecated by an earlier candidate. [Compatibility](../roadmap/compatibility.md) describes the promise for supported names. Check [the import paths](import-paths.md) before upgrading an experimental system.

## Before you change the package

Keep the old tarball, lockfile, a built copy of the game and an exported project. Keep a save from before the upgrade. Record the old engine version, backend and tier with one repeatable scene. Read the [changelog](../../CHANGELOG.md) from the candidate you use through the one you want.

## Change one dependency at a time

Replace the tarball from the same release as the docs. A versioned filename helps avoid confusing a cached package with a new one. For a local copy saved as `vendor/engine-next.tgz`:

```bash
npm install -E ./vendor/engine-next.tgz three@0.186.1
npm ls fresnel-engine three
npx tsc --noEmit
npm run build
```

Use your project's equivalent commands if they differ. Check that one copy of three supplies the game and the engine. If a public name moved to a kit, change the import path. Never reach into `src` in the installed package.

## Acceptance checks

Load the older project, save a copy and reopen it. Try one complete action, including touch, audio, an offline restart and a scene transition. Compare the same scene on both backends where available. Check for missing textures, changed defaults and pauses when an object first appears.

Roll back the build and the matching dependency lock together if a check fails. Newer data can include fields an older reader cannot interpret. Restore the original copy before testing the older build. A cached game can require a second launch after an update.
