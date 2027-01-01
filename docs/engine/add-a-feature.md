# Add a feature page

[Open the cloth example](../../examples/features/cloth/index.html)

Use one small scene that makes the effect visible. In the cloth example a single wind control changes several surfaces. A reader can see the result without opening developer tools.

1. Follow [the cloth entry](../../examples/features/cloth/main.ts). Give your example its own folder under `examples/features`, an HTML entry and a module. Keep scene construction separate from controls so a comparison can set the same state again.
2. Register the HTML input in [the site build](../../vite.config.ts) and give the feature a unique slug in [the catalogue](../../examples/features/catalog.ts). Match the folder to the slug. Include the layer, summary, search words, limits, cost rows and a short public import example.
3. Use the shared loading stages and [feature controls](../../examples/features/shell.ts). Show a first frame before declaring success. If the renderer fails, keep the failure visible. Check portrait, landscape and a resize after opening.
4. Choose a repeatable camera, seed and time. Hold them still when comparing the feature with its control off. Count draw calls and triangles at each quality you describe. Explain whether the feature adds geometry, work per pixel or a separate pass.
5. Build the site. Run the gallery check below, then open the built page itself. Confirm that the catalogue opens your page and you can see the effect change on both backends. The gallery check does not start a renderer.

```sh
npm run typecheck
npm run build:demo
node scripts/features-gallery-smoke.mjs
npm test -- tests/featureCompare.test.ts
```

A software capture can show the picture or an error. It cannot supply a hardware timing. Leave unmeasured timings out. When you [add a guide](write-a-guide.md), its example can use the same feature slug.
