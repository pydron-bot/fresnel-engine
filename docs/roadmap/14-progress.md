# 14 · Interest and resync

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/14-progress.md`.

Two clients converge on different cell sets after 16 drops, 12 duplicates and one reliable snapshot each. The seeded test averaged 849.5 source bytes per tick across clients before loss and duplication, peaking at 14 queued packets.

Run `npm test -- tests/interest.test.ts`.

Only static leaf props are culled. Next add acknowledged delta baselines.
