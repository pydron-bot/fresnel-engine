# Write a Studio extension

[First game](studio-first-game.md) · [Publishing](studio-publishing.md) · [Pit Kit package](../../external/pit-kit)

Pit Kit adds a timed challenge to a game. The package uses the public `component` and `field` constructors from `fresnel-engine/experimental` to write a descriptor. Studio installs the JSON. The package’s JavaScript runs only when the package author builds it.

## Try the package

1. In the engine checkout run `npm ci`, `npm run build`, then `npm pack`. Copy the `package.json` and `build.mjs` from `external/pit-kit` to an empty directory outside the checkout. Put the engine tarball there too. In that directory run the commands below.

```sh
npm install --ignore-scripts --no-save ./fresnel-engine-*.tgz three@0.186.1
npm run build
node_modules/.bin/fresnel --help
```

2. In the Sunrise project, choose **Extensions → Install extension**. Select `pit-kit.studio.json` and confirm **Install**. Once the page reloads, choose **Extensions → Set up a time trial**. Enter **High noon** for the event and **35** for the limit. **Save settings** creates one editable file in Settings.
3. **Export** your project and **Publish game → Timed challenge**. Put both downloads in the package directory. Run the following commands with the actual download names.

```sh
node_modules/.bin/fresnel export Sunrise.fresnel.zip --extension pit-kit.studio.json --preset extension-pit-kit --out trial.zip
cmp Sunrise.zip trial.zip
```

4. Extract the game and serve it like any [web export](studio-publishing.md). The start screen shows the event name and time limit. Drive through the gate before time runs out.
5. **Extensions → Remove Pit Kit** removes the browser installation. Saved settings and component data stay in the project and its editable ZIP. Reinstall to use them. Each browser profile and web origin has its own installed set.

## Author another package

Copy [build.mjs](../../external/pit-kit/build.mjs). Pick a distinct package ID, change the fields and bindings together and rerun the build. Distribute the resulting `.studio.json` with your package. You can also produce the same data with any JSON writer. The [complete descriptor](../../external/pit-kit/pit-kit.studio.json) is the reference example.

| API 1 field | Meaning |
| --- | --- |
| `api`, `engine`, `version` | Use numeric 1, numeric 9 and a three-part package version such as `1.0.0`. Settings and component data use schema version 1. For an incompatible change publish a new ID. |
| `id`, `label` | Lowercase letter followed by 1–20 lowercase letters, digits or hyphens. Short visible title. Studio reserves `<id>/settings` for the component and `extension-<id>` for both the project kind and preset ID. |
| `fields` | One to sixteen fields with simple alphanumeric names beginning with a lowercase letter. Each has a label, default and optional hint. Supported kinds are text, color (`#rrggbb`), boolean, number (finite min and max, optional whole) and choice (1–20 string options). Keep labels, hints and text within 64 characters. |
| `command` | Project menu action to create or edit the settings. Studio stores `{version: 1, values: {...}}` as a local project file. Use just one settings document of each kind. |
| `preset` | Give it a label and base (`web`, `pwa`, `single`). Bind at least one of `accent` to a color field, `subtitle` to text or `seconds` to a number limited to 1–3600. Values are field names. |

In a [component scene](components.md), **Add component** on a root entity offers the package by its label. Its fields appear in the normal inspector with defaults, limits, undo and prefab inheritance. The first root with the component supplies the entire settings record for that preset. Otherwise the preset reads the project settings or the package defaults. Other presets ignore those settings. A missing component definition blocks publishing that scene until repaired.

Studio accepts up to 24 packages, each at most 32 KB. It rebuilds fields from supported types, validates the whole descriptor before installing and refuses duplicate IDs. A package it can’t use, such as one for another engine, stays listed under **Extensions** with the reason until you remove it, and the others go on working. It does not load scripts, fetch URLs or evaluate expressions. To upgrade, remove the installed copy first. Reopen other Studio tabs after a change. Repeat `--extension` for multiple packages in CI.

Run `npm test -- tests/studioExtension.test.ts` for package validation, prefab data preservation and preset selection. `npm run test:studio-export` also installs the package by touch, changes a setting, compares the downloaded game with the CLI and checks the full editable ZIP before and after removal.
