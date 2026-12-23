# 01 · Project migration

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

## 7.52.1 · Large scene setup

When importing a scene with many colliders, call `collisionScene(doc)` once for the entire document. It builds one node index and reuses shared parent transforms during that call. After a transform edit, call it again to get fresh bounds. Earlier results retain their original values.

```sh
npm run build && node scripts/bench-hierarchy.mjs
npm test -- tests/hierarchy.test.ts
```

The benchmark creates 250, 1,000 and 2,500 independent boxes and measures the construction of static collision bounds and the collision world. Each rebuild must return the expected number of boxes and the downward ray must hit `b0`. JSON parsing, rendering and verification are outside the measurements. See the [comparison on hive1](ENGINE_ROADMAP_PROGRESS.md#collider-setup).

The hierarchy tests separately cover 1,500 children sharing one parent, a child-first chain of 12,000 nodes, malformed parent references and reparenting with preserved world poses.

## 7.49 integration

Reject malformed archives and sort embedded assets deterministically. See `2c6949d` on the roadmap branch, integrated from `bae5515`.

Run `npm test -- tests/assetPipeline.test.ts`. For the browser workflow see the [acceptance checks](../../roadmap/README.md).

Remaining work includes future component migrations.

## Earlier checkpoint

Base `14e2abb` on `codex/engine-roadmap`. Find the milestone with `git log -1 -- docs/roadmap/01-progress.md`.

Portable v1 projects upgrade to v2 at export. Plain scene JSON stays at version 1. Four project tests passed including stable re-export and future scene rejection.

Run `npm test -- tests/project.test.ts`.

Next define explicit scene component migrations when node fields become incompatible.
