# Yesterday's project

Open **Versions** using the clock beside Undo, or choose **Versions** in project files. Your current project stays open.

1. Start Play, then stop. Open the new Play entry. Name it **Morning** and choose **Name & keep**. You can also choose **Save version** before making an edit.
2. Rename a building, turn it, or add a pair of trees. Close the tab, return to the same project and open Versions.
3. Open Morning. The current hierarchy stays in place. Check the plan, objects, positions and document list. **Export this version** downloads the earlier project as a regular `.fresnel.zip`.
4. Choose **Bring this back**. This changes the whole project. One Undo returns to the state just before restoring. Redo reapplies it.

[Phone list](studio-versions/phone-list.jpg) · [Desktop preview](studio-versions/desktop-morning.jpg) · [Storage warning](studio-versions/phone-full.jpg)

## What stays

The browser keeps a checkpoint for workspace Play, launching a game from project files, project ZIP and folder export, and downloading a published game. While a project is open and visible, a one-minute check takes an hourly checkpoint if the project changed. The first hour starts on opening a project that has no versions. Repeated Play and export entries may point to the same data. The history is local to this browser and site. Clearing site data or permanently deleting a project removes it. Keep independent ZIP backups.

The list holds up to 30 entries and 50 MiB per project. It counts logical file sizes once per distinct stored file, plus metadata and pictures. Existing text and binary files are referenced by checksum. Each version retains its own manifest reference, time, summary and preview. Editing an object replaces its containing document. The storage system does not split a single document into smaller patches. A project whose files already exceed the limit still saves normally, but cannot keep an extra checkpoint. The separate 50-step undo history still applies.

- Oldest unnamed entries go first. A named version occupies a slot until **Unpin**. If all the space is pinned, Studio warns and skips the new checkpoint.
- When the browser refuses a normal save for lack of space, Studio can release automatic versions and retry once under the cross-tab lock. A still-full disk can prevent saving. It never replaces the current project with a partial save. With no Web Locks, Studio skips cross-tab collection to protect work in progress.
- If a second tab saves while you preview an earlier version, the restore is refused. Close Versions and check the newer project before trying again. Restoration checks the saved files and changes the project pointer and undo history in one database transaction.
- A thumbnail is a plan of one scene or world, with object positions in document coordinates. It does not execute scripts or load models. The detail list shows up to 100 objects. Other project types get a document and asset count. The summary highlights the first few changes.

## Reproduce

Run `npx vitest run tests/studioYesterday.test.ts` and `node scripts/studio-yesterday.mjs`. Set `ROADMAP_SHOTS` to a directory to save screenshots. The browser run uses fresh Chromium contexts at 390 × 844 with touch and 1280 × 800 with a mouse. It makes an edit in a second tab while the first previews an older version. It also lowers the test origin's quota to 1 KiB and requires a real IndexedDB write refusal before checking the warning and reopening the current project. The browser run does not measure phone hardware performance.
