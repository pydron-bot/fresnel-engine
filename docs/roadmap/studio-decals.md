# Paint signs of use onto a Studio world

Open a project in Studio. Choose **New → Trail valley** or open an existing tiled world. Frame a patch of ground or a fixed wall, then choose **Decals** above the view.

1. Tap the picture at the top of the drawer. Try **Asphalt crack** on the road, **Bolt rust** under a fitting or **Peak poster** on a blank wall. **Import picture…** accepts PNG, JPEG and WebP files up to 8 MiB. A transparent background reveals the surface around the print. Studio fits the image into a 512 px square, preserving its proportions.
2. **Stamp** places one copy at the point you tap. **Hide** moves the controls out of your way and **Edit** brings them back. Two fingers orbit and cancel a pending stroke. With the canvas focused, Enter stamps at the centre.
3. Pick a mark in **Placed decals** to change **Size** (0.1 to 6 m), **Turn**, **Wear** or **Tint**. **Copy** keeps those choices for the next tap. **Front** and **Back** move one place in the stack. Try overlapping a poster and a sticker, then swap them.
4. For a line of scattered gum, choose **Gum**, set **Seed** to 230, select **Scatter** and drag. Each sample tries five placements, skips air and steep corners and stops at 40 marks per stroke. The same seed repeats the offsets at the same position. Undo removes the entire stroke. Redo restores it.
5. Choose **Done** and **Play**. Wait for **Saved** before reopening. Click the project name, select **Publish game**, choose **Single file** and open the downloaded HTML offline.

[Phone picture picker](../proof/j326/phone-shelf.jpg) · [One tap](../proof/j326/phone-stamp.jpg) · [Scattering on desktop](../proof/j326/desktop-scatter.jpg)

## What travels with the world

The project stores a [version 1 decal document](decals.md) under `marks` in the world layout. Embedded images travel with the published game. The art is loaded on demand and a world with no marks has no atlas in its layout. Removing the last use of an imported picture drops it from the layout. External URLs are refused. These pictures belong to the project, independent of the separate tile archive format.

Placement is fixed in world space. Moving the wall leaves the projector at its original position. Use **Copy**, tap the new surface and delete the old mark. Rebuilding a view clips against the visible mesh triangles. Town walls that lack vertex normals get temporary face normals from their active triangles. Play clips again as tiles enter or leave. A storm raises the wetness of each decal batch. Imported pictures use the default material response. The starter set also supplies normal and roughness maps.

## Picture review

Each pair uses the Town designer’s row house and road, with the same camera distance to the centre of each group. The regular Studio storm supplies fog, rain and the change in lighting. All 12 marks in each half were checked for clipped geometry. A hairline crack can become hard to see at 15 m.

| View | Day | Rain |
|---|---|---|
| Phone at 5.5 m | [Wall and road](../proof/j326/phone-day-5.5.jpg) | [Wall and road](../proof/j326/phone-rain-5.5.jpg) |
| Phone at 15 m | [Wall and road](../proof/j326/phone-day-15.jpg) | [Wall and road](../proof/j326/phone-rain-15.jpg) |
| High at 5.5 m | [Wall and road](../proof/j326/high-day-5.5.jpg) | [Wall and road](../proof/j326/high-rain-5.5.jpg) |
| High at 15 m | [Wall and road](../proof/j326/high-day-15.jpg) | [Wall and road](../proof/j326/high-rain-15.jpg) |

| Software WebGPU | Render pixels | Shadow map | Draw calls day / rain | Triangles wall / road in daylight |
|---|---|---|---|---|
| Phone | 1055 × 487 | 1024² | 6 / 7 | 5775 / 5817 |
| High | 2240 × 1050 | 2048² | 6 / 7 | 5775 / 5817 |

The 16 screenshots were repeated with software WebGL 2. The largest frame mean absolute difference was 0.17 out of 255 per RGB channel (Phone, rainy wall at 15 m). On both backends and both screens the editor test checked copying, changing layer order, deleting, scatter, undo, redo, importing a picture, opening after reload and running the published game with the network disabled. It checks that the player builds decal geometry. The starting camera faces away from the marks.

These are totals for the review scene. The 12 starter marks use one batch. Changing to an imported picture starts a separate batch so that overlapping marks keep their order. The three starter WebPs take 376,256 bytes before embedding. Uncompressed RGBA with mipmaps amounts to about 9.2 MiB across all three maps. No device frame times were measured.

[Art sources and prompts](../proof/j326/prompts.md) · [Renderer contract](decals.md)

```sh
node scripts/studio-decal-atlas.mjs --check
npm test -- tests/studioDecals.test.ts tests/placedDecals.test.ts
node scripts/studio-decals.mjs
node scripts/studio-decals.mjs --webgl
ROADMAP_SHOTS=/tmp/studio-town node scripts/studio-decal-review.mjs
ROADMAP_SHOTS=/tmp/studio-town-gl node scripts/studio-decal-review.mjs --webgl
```
