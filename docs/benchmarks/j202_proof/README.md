# Job 202 — Evening Street Second Pass (`feat/evening-street-2`)

Real **NVIDIA Quadro P1000** captures (`FRESNEL_GPU=1 xvfb-run -a`, `dist-demo/features/evening-street/index.html`):

- `wgpu_high_street.jpg` / `wgl_high_street.jpg` (`1280×720`, Detailed): luminous blue-hour civil twilight sky, quiet multi-tone brick with visible lime mortar, damp slate sidewalks, warm streetlamps as accents, seamless real planar wet-pavement reflections (replaced `ReflectorNode` after isolating an oblique-clip projection seam with a dedicated mirrored camera `roadReflectRT`), `THREE.RenderPipeline` + AgX roll-off, luminance-weighted micro-grain (`0.0018`), zero console errors/warnings on WebGPU.
- `wgpu_high_street_menu.jpg`: minimal collapsed-by-default folding menu in plain words (`← Features` back link, no dev stats, no job numbers, no `"tier"`).
- `wgpu_high_bar.jpg` & `wgpu_high_brick.jpg`: unobstructed `HARBOR BAR` window, emerald/amber bottles with tapered necks, and matched recessed parallax brick pilasters sharing the exact same quiet brick & lime mortar pack.
- `wgpu_high_mirror.jpg` & `wgl_high_mirror.jpg`: live street mirror and blue-hour coastal harbor doorway portal right-side up with exact WebGPU/WebGL 2 parity.
- `wgpu_phone_street.jpg`, `wgl_phone_street.jpg`, `wgpu_phone_mirror.jpg` (`390×844`, Phone): dedicated portrait framing, lush `lod[1]` street trees, real planar wet-road reflections (`320px` RT), live mirror & harbor doorway reflected in the wet granite setts.
