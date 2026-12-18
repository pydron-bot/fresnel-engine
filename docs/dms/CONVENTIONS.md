# DMS conventions: rules of the road

Branches, releases, file classification, shader prewarm, clean-room policy. [← index](../DMS.md)

- **Branches and releases.** One branch per piece of work; each release gets a version bump (`npm run version:sync`),
  a CHANGELOG entry and a tag. Run big phases one at a time.
- **New `src/` files** must be classified in both `tests/dependencyRules.test.ts` and `scripts/codemod-7.0/layers.mjs`.
- **No mid-game shader compiles:** prewarm every mesh and material before `pipeline.prewarm({ includeHidden: true })`.
- **Never edit** `/home/dmw/dev/curbside`, `src/webgpu/sky/clouds.ts` or `examples/cloud-lab`.
- **Smoke tests** use a free port (`--port=4218`); `scripts/smoke.mjs` now fails fast or picks a free port itself.
- **Clean room.** Expired prior art (e.g. NaturalMotion `EP 1 392 556 B1`) and peer-reviewed papers are fair game. Active
  studio patents (e.g. Take-Two `US11620781B1`, active NaturalMotion / Zynga claims) must not be copied or reverse
  engineered; all DMS code is original, derived from the published literature below.
- **Every realism phase:** tune with `dms:batch --sweep` on seeds 1–48, validate on unseen seeds, update the baselines.
