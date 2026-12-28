# Drawing a town by touch

In Studio, open Worlds. Choose **New town** for a flat green site, **Harbour town** for the inlet or **Dockside** for the mill and warehouses. Direct links end in `world.html?world=blank`, `?world=town` or `?world=dockside`. Each saves separately in this browser.

1. In a sample, **Town → New town** clears the roads, buildings, woods and terrain edits while retaining the base site. Undo restores them together. To start with completely empty land, choose the flat site from Worlds.
2. Tap **+ Road**. Leave **Level** checked to keep the deck at the chosen height even if a point lands on the seabed. An [amber outline](studio-proof/town2-touch-bridge.jpg) marks the span. Turn off Level to sample the terrain. **Finish** populates both banks if **Fill street** is checked.
3. Under **Town → Along**, choose a style or mix kinds. The [arrow and outlines](studio-proof/town2-touch-preview.jpg) follow the road direction, side and setback. Apply commits what fits. Use Dockside on a long straight street with room behind it. Where plots have space, houses get beds, hedges, a path and sometimes a driveway. The gardens are shared scenery, sized to the space between the house and pavement.
4. In **Edit**, tap a house or drag it. [Pin](studio-proof/town2-touch-pin.jpg) keeps it in place across street edits. Release returns the lot to the generator. **Wood** traces a closed area with one stroke. Existing circular woods still open.
5. **Play** starts traffic. Switch **Street → Car → Above**. Drag the hour from 13 to 20 or tap **Dusk**. Street and window lights, fog and sky blend in place. Traffic chooses turns at crossings and follows a curved return at a road end. For the JSON build and editable backup see [Harbour town](studio-towns.md).

To take control or download a standalone web game, see [Walk, drive and publish](studio-town-play.md).

## Touch recording

| Editor | Taps | Strokes | Time to moving traffic |
|---|---:|---:|---:|
| [Before](studio-proof/town2-before.webm) at 75256c7b | 28 | 0 | 12.202 s |
| [After](studio-proof/town2-after.webm) | 12 | 1 | 7.170 s |

One consecutive pair of scripted runs at 390 × 780 in software WebGL 2. Time starts with the first action after the scene is ready and excludes the extra second recorded at the end. Both clear the sample and build two populated roads, a bridge, a crossing, a wood and 21 buildings. The old tool places a circle. The new stroke gives a slightly different boundary (74 vs 72 props overall). Gestures fell 54% and time fell 41%. The time target of half was missed. These runs include software rendering and recording costs and do not measure human tap speed.

## Visual checks

| View | Above | Street | Car |
|---|---|---|---|
| phone · day | [above](studio-proof/town2-phone-day-above.jpg) | [street](studio-proof/town2-phone-day-street.jpg) | [car](studio-proof/town2-phone-day-car.jpg) |
| phone · dusk | [above](studio-proof/town2-phone-dusk-above.jpg) | [street](studio-proof/town2-phone-dusk-street.jpg) | [car](studio-proof/town2-phone-dusk-car.jpg) |
| desktop · day | [above](studio-proof/town2-desktop-day-above.jpg) | [street](studio-proof/town2-desktop-day-street.jpg) | [car](studio-proof/town2-desktop-day-car.jpg) |
| desktop · dusk | [above](studio-proof/town2-desktop-dusk-above.jpg) | [street](studio-proof/town2-desktop-dusk-street.jpg) | [car](studio-proof/town2-desktop-dusk-car.jpg) |

[Dockside on a phone](studio-proof/town2-touch-dockside.jpg) · [Mill street at dusk](studio-proof/town2-mouse-mill.jpg) · [Mouse preview](studio-proof/town2-mouse-preview.jpg) · [Bridge points](studio-proof/town2-mouse-bridge.jpg)

Chromium with software WebGPU, 844 × 390 and 1120 × 740. Phone peak over six views was 60 draws and 156,409 triangles. Zero new pipelines across the camera and time changes. The browser and command line produced identical 630,585-byte game files. No physical phone tested.

```sh
npm run build:studio
ROADMAP_SHOTS=/tmp/views node tools/editor/town-smoke.mjs --webgpu --draw
ROADMAP_SHOTS=/tmp/tools node tools/editor/town-tools-smoke.mjs
node tools/editor/town-tools-smoke.mjs --webgpu
# Build the older checkout separately first with npm run build:studio.
STUDIO_BASE=../older ROADMAP_SHOTS=/tmp/pair node tools/editor/town-touch.mjs --before
ROADMAP_SHOTS=/tmp/pair node tools/editor/town-touch.mjs
```
