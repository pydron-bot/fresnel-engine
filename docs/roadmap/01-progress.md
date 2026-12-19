# 01 · Project migration

## 7.49 integration

Reject malformed archives and sort embedded assets deterministically. See `2c6949d` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/assetPipeline.test.ts`. For the browser workflow see the [acceptance checks](README.md).

Remaining work includes future component migrations.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/01-progress.md`.

Portable v1 projects upgrade to v2 at export. Plain scene JSON stays at version 1. Four project tests passed including stable re-export and future scene rejection.

Run `npm test -- tests/project.test.ts`.

Next define explicit scene component migrations when node fields become incompatible.
