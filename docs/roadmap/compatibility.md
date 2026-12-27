# Compatibility

What a new release may change, for code that uses Fresnel and for files people have saved.

## Which exports are promised

[`scripts/api/api.json`](../../scripts/api/api.json) lists every export of every entry point as `supported` or `experimental`, and ships with the package. Everything in `fresnel-engine/experimental` is experimental. A few early names in the other entry points are too, listed with the reason in [`standing.mjs`](../../scripts/api/standing.mjs).

- **Supported** stays until it has been deprecated and its time is up.
- **Experimental** may change or go in any release.

## Version numbers

From 9.0.0:

| Release | May |
|---|---|
| Patch, 9.0.x | Fix. No export goes, no saved format changes. |
| Minor, 9.x.0 | Add exports, deprecate supported ones, change experimental ones, add a version of a saved format. |
| Major, 10.0.0 | Remove what an earlier release deprecated. |

Until 9.0.0, a candidate may remove what an earlier candidate deprecated.

## Deprecating an export

1. Keep it working. Mark the declaration `@deprecated` and say what to use.
2. If it is a function or class, call [`deprecate()`](../../src/core/deprecate.ts) from it. It warns once, and never in a production build:

   ```ts nocheck: one call, inside the old function
   deprecate('oldName()', { since: '9.1.0', removal: '10.0.0', use: 'newName()' });
   ```

3. Add a record to [`changes.json`](../../scripts/api/changes.json): `{ "entry": "fresnel-engine", "name": "oldName", "deprecated": "9.1.0", "removal": "10.0.0", "use": "newName" }`.
4. Say so in that version's section of the changelog, with the name in backticks and the word "deprecated".

Run `npm run api` after changing exports. It refuses to write while a supported export is missing, became experimental or turned into another kind of thing without all four. A [unit test](../../tests/apiSurface.test.ts) checks the same. A name that was never in a release can be taken out of `api.json` by hand.

The check knows names and kinds. It doesn't see a changed parameter, member or type: treat one that breaks callers as a removal, and add a new name instead.

## Saved files

The [support matrix](support.md#saved-files) lists the formats and the versions each release reads.

- **A new meaning is a new version.** Adding an optional field that old readers may drop is not.
- **Old versions keep opening.** Reading one brings it up to date in memory. Dropping a version needs a major release.
- **A newer version is refused** with a message that says it is newer, and stays as it was. Curbside's progress is the exception: it is played, and what isn't known is written back.
- **The original is kept.** Before a migrated or unreadable save is written over, copy it with [`keepOriginal()`](../../src/core/storage.ts). `SaveStore` does this itself.
- **Every version has a fixture**, written by the release that introduced it, in [`tests/fixtures/formats`](../../tests/fixtures/formats). Never regenerate one. A new version adds its fixture, its row and its case in the [format test](../../tests/savedFormats.test.ts).
