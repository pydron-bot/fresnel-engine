# Review and combine Studio projects

Open **Project files → Teamwork**. Everything travels through local files. The project on this device is **ours**. The other editor’s project is **theirs**. Keep the original export as the common starting point.

## One project, two editors

1. Export the same project to both devices before editing. Keep a copy named `base.fresnel.zip`. Both editors should start with that archive, so the objects, prefab instances and mission links have the same IDs.
2. On one copy, change the police prefab’s paint and the first objective. On the other, change its light bar and a line of dialogue. Set a different mission reward in each copy, then export the second copy.
3. On the first device choose **Teamwork → Merge into this project**. Pick the original archive under **Common starting point**, then the second copy under **Incoming project**. A retained restore point is also a valid starting point if it really is the shared version.
4. The only question should be the reward. Compare the original amount with the two choices. Tap **Try theirs**, pick the mission and play it. The trial temporarily uses local values for unanswered questions. **Back to review** closes the game. Select the amount to keep. **Previous answer** takes a choice back. When many questions are open, **Use ours for all** or **Use theirs for all** answers them at once.
5. Review what will change against your local copy. **Left out** lists what the incoming project has and the result does not, because it was deleted here. **Try result** opens any supported start, including a scene using the edited prefab. **Apply merge** saves one project step. **Undo** takes all of it back. Closing the review without applying leaves the project alone.
6. Export the merged project and send it back. The other editor merges it in the same way, with the copy they sent as the common starting point, and gets everything without a question. An archive that `fresnel merge` wrote can also simply be imported there.

**Compare versions** can open two archives, a folder and an archive, or the current project and a restore point. Folder selection requires a browser with a directory picker. On a phone, use archives. The restore points are the undo history on this device. Export a file for a permanent milestone. For long reviews, search for an object or field and page through the results. Movement plots use X and Z at the same scale, with full coordinates underneath. Colours show both swatches. Choose **Show model** under each version of a replaced GLB for side-by-side previews. Asset replacements use checksums, so a renamed file is distinct from a new model in the same slot.

## How merging works

- The two sides are compared with the base, by document and asset ID. Objects with IDs match across list moves. The merge keeps the original order numbers and prefab paths. Independent position axes combine. Changing a value to null is distinct from deleting the field. A deletion competing with an edit becomes a question.
- A camera rotation is a unit. Numbered goals, replies and lines can refer to each other. When a route is reordered or grows on one side while the other edits its graph, review the linked graph together. Other lists without IDs, such as camera keys, match by position. When one side has reordered such a list and the other changed it, you choose one of the two lists. World tiles match by their place in the world. Where both sculpted or painted the same ground, one question covers those points and the rest of both edits stays.
- Curbside maps and TETHER arenas merge too. Street props, parking spots and boats that both people added are all kept. In an unfinished arena, new things that got the same number on both sides are all kept, and the incoming ones get free numbers. An arena box changed on both sides is one question. If the merged map could not be opened, you keep one of the two maps whole.
- A renamed file is one question, with its place in the folder. Two new files with the same name are both kept, one with a number in its file name.
- If one side deleted a file and the other still uses it, you decide whether it stays. The same goes for two versions of a document that do not work together, such as a part added to something the other side removed: you keep one whole document. Nothing that would break the project can be applied.
- Review checks the manifest, document formats, local links, component instances, overrides, hierarchy and supported objective types. What was already broken in one of the two projects is listed as such and does not stop the merge. A missing custom component type retains its saved fields. Install its extension before trying to play it.
- A [behavior](studio-behaviors.md) is compared line by line. Edits on different lines are both kept, and two edits of the same lines are a question. If the combined code no longer compiles, for example because both sides added a variable with the same name, you keep one whole version. If both sides were the first to set up the parts and points of the same model, you choose one of the two setups.
- Two exports do not prove which version they started from. A starting point that shares no file with the projects is refused. Exports also carry checksums of up to 50 earlier steps. If those show that the starting point is newer than one of the projects, or if it is the incoming file itself, the review says so. In other cases a wrong starting point can look like deletions, so read **Left out** before you apply. This workflow does not synchronize live edits between devices.

## Versioned libraries

Choose **Share a library** in the source project, enter a version such as `1.0.0`, and select prefabs, component scenes, music or HUD files. The download includes their referenced files. A component scene carries its data and overrides. Extension code is installed separately via [Studio extensions](studio-extensions.md).

In another project choose **Install or update library**. Select the library ZIP, review the files and choose **Apply library**. The installed files have their original IDs, so instances can keep using them as the library changes. Keep the library’s source project. Make changes there, increase the version and export again. Locally changed files that the new release also changes get a choice before replacement. Keep the original ZIP to install an earlier version later, or use **Undo** right away. The same file cannot belong to two libraries in a project. If an update no longer has a file that your project uses, you can keep it as a file of your own. When two versions of a project hold different versions of a library, the merge asks which one stays and takes all its files from there. A file you changed yourself is merged as usual.

## Command line

Use the same [published CLI](studio-publishing.md) as Studio. Inputs can be project archives or project folders. Review reads folder edits even when a file’s recorded checksum is older. Archives are always checked strictly.

```sh
fresnel diff base.fresnel.zip ./working
fresnel diff ours.fresnel.zip theirs.fresnel.zip --json
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --json
```

The JSON merge report contains changes, questions and issues, notes about a doubtful starting point or old breakage, and `left`: what ours deleted and theirs still has. Each question includes the original value, local and incoming values and a stable path. A missing JSON field means absence. Copy the question path from the report into a quoted argument. Repeat `--pick` for each decision, or add `--rest ours` or `--rest theirs` for all that are left. This example uses the first question and assumes it is the only one.

```sh
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --json > review.json
path=$(node -p "require('./review.json').questions[0].path")
fresnel merge base.fresnel.zip ours.fresnel.zip theirs.fresnel.zip --pick "$path=theirs" --out reviewed.fresnel.zip
```

Without an output option, merge is a dry run. A new archive is written only on success. The archive also records which versions went into it, so a device with one of them can import it as the newer one. Exit 0 means the review completed, 1 means questions or validation issues remain, and 2 indicates bad arguments or an unreadable input. A review with open questions writes its report before returning 1.

For a local Git merge driver on archives, add `*.fresnel.zip merge=fresnel` to the consuming project’s `.gitattributes` and configure the driver in that repository.

```sh
git config merge.fresnel.driver 'fresnel merge %O %A %B --driver'
```

Only `--driver` replaces an input. On a clean result it replaces Git’s temporary local archive. A conflict, a damaged archive or a file that both branches added separately leaves it untouched and returns nonzero so it can be reviewed manually. Use the three Git stages for a manual review. Keep the reviewed archive as the resolution.

Run `npm run test:studio-teamwork` to exercise the CLI and both browser layouts. Run `npm test -- tests/studioTeam.test.ts tests/studioMerge.test.ts tests/hudLayout.test.ts` for the merge, attempts to lose work with it, the 5,000-object comparison, library rollback and archive checks.
