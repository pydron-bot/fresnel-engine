# Studio recovery across tabs

[Open Studio](https://deeek.org/fresnel-engine/studio/index.html) and choose **Drafts** in the footer. A main draft is the shared autosave for this browser and scene slot. A recovery copy holds the work from a tab that started from an older version or never loaded the main draft. Both include referenced GLB files.

## Try two edits

1. Open Studio in two tabs on the same origin. In the first, choose **Restore autosave** if a main draft already exists. Add a box and wait for **Autosaved locally** in the Scene panel.
2. In the second tab, choose **Restore autosave**. The two tabs now have the same starting revision.
3. Add a light in the first tab and wait for the save to finish. In the second tab, add another box. The footer changes to **Copy saved · Review**. The first tab keeps its light and the second keeps its box.
4. Open **Copy saved · Review**. You can download either version with **Export**, without replacing the scene or its undo history. To continue with the box, choose **Make main** on its copy. The prior main, including the light, moves to the recovery list.
5. In the other tab, use **Drafts → Restore** on the new main before continuing. Restore opens the selected scene with a fresh undo history. If either tab saved while the list was open, choose **Refresh** to see the latest revisions.

**Restore autosave** always opens the main draft. **Restore** on a recovery copy leaves that saved snapshot intact. Its next edit creates a separate copy unless you first make it the main draft. **Delete** removes the selected recovery copy after confirmation. The main draft has no delete control.

## Storage and limits

- A change schedules a save after 400 ms. Opening Drafts flushes a pending edit. Wait for a successful save before leaving the page. Export a file for independent backups, especially if storage is full or disabled.
- Studio shares a main draft per origin and slot. The default scene, Wall, Checkpoint, Signals and Bay have separate slots. The explicit Bay preview handoff uses its own storage key. Use the same browser profile, protocol, host and port for recovery. Refresh older editor tabs before working together.
- The current tab updates one recovery copy as it edits. Copies remain until you promote or delete them, or the browser clears site storage. There is no automatic merge or cloud sync. Model sizes in the list count embedded bytes only.
- Local drafts from earlier Studio versions appear as **Earlier autosave**. Restore them to continue. Opening a file after reloading Studio leaves an unseen main draft protected.

## For developers

`tools/editor/autosave.ts` reads a small per-slot index and checks the expected revision in the same IndexedDB transaction that writes the project and index. Each tab queues its own writes. A stale save gets a private copy key. Promotion checks both displayed revisions and stores the displaced project, chosen project and index atomically. An aborted transaction leaves the previous committed state intact. The browser controls storage quota and persistence.

Browser checks draw in software and need no display. `FRESNEL_GPU=1` runs one in a window on the machine's own Vulkan driver instead (under `xvfb-run -a` on Linux without a desktop).

```sh
node_modules/.bin/tsc -p tools/editor
node_modules/.bin/vite build --config tools/editor/vite.config.ts
node tools/editor/recovery-smoke.mjs
node tools/editor/recovery-smoke.mjs --webgpu
```

The tests share one browser context across two pages. They import a Curbside crow, edit concurrently, reject a stale promotion, export a project, reload and restore its embedded model. A separate storage test writes 2,000 nodes with an 8 MiB synthetic binary payload, checks competing writes, rejects stale deletion and verifies the promoted data. The payload tests serialization and storage. The test does not render 2,000 models. Another case reads a legacy draft and checks that a failed clone leaves the old revision readable and subsequent queued writes succeed. Set `STUDIO_SHOTS` to an existing directory to save the narrow-layout recovery dialog.
