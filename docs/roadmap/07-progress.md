# 07 · Panel collision

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/07-progress.md`.

Two panel checks pass. A threshold impact removes the door and unsupported lintel in one tick. The side piece survives checkpoint restore.

Run `npm test -- tests/panel.test.ts`.

The owner must reserve collider IDs for the panel lifetime. Next pool visual debris.
