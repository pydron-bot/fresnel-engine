# 03 · Source manifests

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/03-progress.md`.

Embedded assets now include counts, size and a deterministic FNV change marker. Renames preserve IDs and mismatches reject the whole import. Four project tests passed.

Run `npm test -- tests/project.test.ts`.

The marker is for accidental drift only. Next collect geometry bounds and benchmark derivatives.
