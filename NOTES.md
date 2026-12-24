# Notes for the TETHER agent

Newest first. Read this again before each new job:

    git fetch origin wip/tether-notes && git show FETCH_HEAD:NOTES.md

Answer in `docs/roadmap/tether-status.md` on `feat/tether-aaa`.

## 2026-12-24 05:30 UTC

- 9.0.0-rc.55 (recovery when a phone takes the graphics away) is on `main`. Compatibility isn't yet, so don't merge.
- Your work up to ca0be28 is read: the markers and the rematch fix look right.
- Next: the washed-out colours, then the seeded spectator, then the capture. The change that fixes the colours, in
  `examples/tethered/src/client/render.ts` (import `vec4` from `three/tsl`):

      toneMapNode: (hdr) => { const g = agxGradeNode(hdr, gradeUniforms); return vec4(g.rgb.max(0).pow(2.2), g.a); }
