# Review and combine Studio projects

Open **Project files → Teamwork**. Everything travels through local files. The project on this device is **ours**. The other editor’s project is **theirs**. Keep the original export as the common starting point.

## One project, two editors

1. Export the same project to both devices before editing. Keep a copy named `base.fresnel.zip`. Both editors should start with that archive, so the objects, prefab instances and mission links have the same IDs.
2. On one copy, change the police prefab’s paint and the first objective. On the other, change its light bar and a line of dialogue. Set a different mission reward in each copy, then export the second copy.
3. On the first device choose **Teamwork → Merge into this project**. Pick the original archive under **Common starting point**, then the second copy under **Incoming project**. A retained restore point is also a valid starting point if it really is the shared version.
4. The only question should be the reward. Compare the original amount with the two choices. Tap **Try theirs**, pick the mission and play it. The trial temporarily uses local values for unanswered questions. **Back to review** closes the game. Select the amount to keep. **Previous answer** takes a choice back.
5. Review what will change against your local copy. **Try result** opens any supported start, including a scene using the edited prefab. **Apply merge** saves one project step. **Undo** takes all of it back. Closing the review without applying leaves the project alone.

**Compare versions** can open two archives, a folder and an archive, or the current project and a restore point. Folder selection requires a browser with a directory picker. On a phone, use archives. The restore points are the undo history on this device. Export a file for a permanent milestone. For long reviews, search for an object or field and page through the results. Movement plots use X and Z at the same scale, with full coordinates underneath. Colours show both swatches. Choose **Show model** under each version of a replaced GLB for side-by-side previews. Asset replacements use checksums, so a renamed file is distinct from a new model in the same slot.

## How merging works

- The two sides are compared with the base, by document and asset ID. Objects with IDs match across list moves. The merge keeps the original order numbers and prefab paths. Independent position axes combine. Changing a value to null is distinct from deleting the field. A deletion competing with an edit becomes a question.
- A camera rotation is a unit. Numbered goals, replies and lines can refer to each other. When a route is reordered or grows on one side while the other edits its graph, review the linked graph together. Equal-length lists without IDs otherwise match by position. Check any simultaneous reordering of unnamed items by playing the result.
- Review checks the manifest, document formats, local links, component instances, overrides, hierarchy and supported objective types. Existing broken references also block **Apply**. Fix the named file or use a corrected input and review again. A missing custom component type retains its saved fields. Install its extension before trying to play it.
- There is no way to prove ancestry from a pair of arbitrary exports. Picking unrelated projects or an incorrect base can look like mass additions or deletions. Cancel if the review looks wrong. This workflow does not synchronize live edits between devices.

## Versioned libraries

Choose **Share a library** in the source project, enter a version such as `1.0.0`, and select prefabs, component scenes, music or HUD files. The download includes their referenced files. A component scene carries its data and overrides. Extension code is installed separately via [Studio extensions](studio-extensions.md).

In another project choose **Install or update library**. Select the library ZIP, review the files and choose **Apply library**. The installed files have their original IDs, so instances can keep using them as the library changes. Keep the library’s source project. Make changes there, increase the version and export again. Locally changed files that the new release also changes get a choice before replacement. Keep the original ZIP to install an earlier version later, or use **Undo** right away. The same ID cannot be owned by two libraries in a project. A library update that removes a referenced item requires you to fix the references first.

## Command line

Use the same [published CLI](studio-publishing.md) as Studio. Inputs can be project archives or project folders. Review reads folder edits even when a file’s recorded checksum is older. Archives are always checked strictly.

```sh
fresnel diff base.fresnel.zip ./working
fresnel diff ours.fresnel.zip theirs.fresnel.zip --json
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --json
```

The JSON merge report contains changes, questions and issues. Each question includes the original value, local and incoming values and a stable path. A missing JSON field means absence. Copy the question path from the report into a quoted argument. Repeat `--pick` for each decision. This example uses the first question and assumes it is the only one.

```sh
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --json > review.json
path=$(node -p "require('./review.json').questions[0].path")
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --pick "$path=theirs" --out reviewed.fresnel.zip
```

Without an output option, merge is a dry run. A new archive is written only on success. Exit 0 means the review completed, 1 means questions or validation issues remain, and 2 indicates bad arguments or an unreadable input. A review with open questions writes its report before returning 1.

For a local Git merge driver on archives, add `*.fresnel.zip merge=fresnel` to the consuming project’s `.gitattributes` and configure the driver in that repository.

```sh
git config merge.fresnel.driver 'fresnel merge %O %A %B --driver'
```

Only `--driver` replaces an input. On a clean result it replaces Git’s temporary local archive. A conflict leaves it untouched and returns nonzero so it can be reviewed manually. Use the three Git stages for a manual review. Keep the reviewed archive as the resolution.

Run `npm run test:studio-teamwork` to exercise the CLI and both browser layouts. Run `npm test -- tests/studioTeam.test.ts tests/hudLayout.test.ts` for the merge, 5,000-object comparison, library rollback and archive checks.
