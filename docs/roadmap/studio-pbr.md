# Put your own textures on a Studio object

Select a box or an imported model. Open **Inspect → Material shelf** in a scene or tiled world. Use **Apply to** to pick the whole object, one box face or one material slot on a model.

1. Open **My pictures → Brick wall**. Try **Repeat** at 2 m and **Rotation** at 12°. On a phone, scroll inside the panel to keep the preview visible.
2. To use your own set, tap **Pick pictures or ZIP**, or drop the files into the panel. Studio pairs maps by filename. A single photo becomes the color. Check the thumbnail and dimensions beside each menu. Tap a menu to change the assignment. Choosing a slot already in use swaps the assignments. **Off** leaves a picture out. To clear an existing map, set it to **Off**.
3. Try **More → Normal strength** at 0.83 and **Clear coat** at 0.25. Scroll down to add wear, dust, wetness or frost. For a procedural base instead, choose any of the 44 shelf recipes and tap **Edit a copy**. You can switch between **Shelf pattern** and **Plain surface** while editing. A color map replaces the procedural color.
4. Type a name and tap **Save & apply**. The choice now appears under **Saved in project**. **Apply** alone keeps it on the object. **Cancel** drops the preview. One undo also removes the new named material. A named material applies a copy, so later edits leave other objects intact.
5. Select a single material slot and tap **Original** to show the imported material there, even under a whole-object assignment. Choosing **Original** for the whole object removes every assignment. The model in the catalog stays unchanged.
6. Choose **Project → Publish game → Single file**. Open the downloaded HTML offline. The pictures travel in the material and scene or world data, so a player needs no connection to the texture source. Reusing the same pictures in many documents can increase project size. The renderer shares identical active images in the same color space.

| Assign pictures | Edit the finish | Open the single file offline |
| --- | --- | --- |
| ![Map assignments on a phone](studio-pbr/phone-maps.png) | ![Physical settings on a phone](studio-pbr/phone-more.png) | ![The box in the published game](studio-pbr/phone-offline.png) |

[See one painted slot on a Blender windmill](studio-pbr/model.png). The sails and other parts keep their original materials.

## Read the map names

| Picture | Example ending | How it works |
| --- | --- | --- |
| Color | `_BaseColor`, `_Color`, `_diff` | sRGB. Use white tint for the original color. |
| Normal | `_NormalGL`, `_NormalDX`, `_nor_gl` | Direction of fine detail. DirectX flips green. If dents appear raised, try switching it. |
| Roughness, metalness | `_Roughness`, `_Metallic` | White means rougher or more metallic. Each slider scales its map. |
| Occlusion | `_AO` | Darkens indirect light in crevices. |
| Packed | `_ORM`, `_arm` | Red carries occlusion, green roughness and blue metalness. A separate map takes priority for its channel. |
| Height | `_Displacement`, `_Height` | Relief changes shading without moving vertices or collision. Phones omit this map. |
| Glow | `_Emissive` | Scales light emitted by the material. It does not light adjacent objects. |
| Opacity | `_Opacity`, `_Alpha` | White is opaque. Use a grayscale picture. |

All maps except color use linear data. For extra control, **More** includes coat roughness, sheen, transmission, thickness in meters, index of refraction, iridescence, anisotropy and light depth in millimeters. Transmission can add a separate rendering pass. Light depth applies the shelf's subsurface scattering. A plain material with default index 1.5 and all physical effects off uses a standard material. Zero normal strength, occlusion strength, relief or glow avoids loading that dedicated map.

To keep a silhouette visible in shadow, try [Rim light](studio-material-shelf.md#rim-light) under **Edit a copy**. Start with a low strength and compare the same surface at noon and at night.

## Scale and storage

A box or a model with missing or collapsed UVs uses the shelf's world-space projection. A model with UVs keeps its layout. Studio estimates a repeat from the mesh area relative to the area of its UV triangles, then accounts for uniform scale. Stretched UV islands or nonuniform object scaling can still stretch a texture. For a moving object use a model with good UVs to keep the pattern attached.

Import still PNG, JPEG or WebP images, individually or in a ZIP. Each source may be at most 24 MiB, 25 megapixels (a phone's ordinary photo) and 8192 pixels per edge. A batch may contain 24 images totaling 96 MiB unpacked. Studio reduces the longest edge to 1024 pixels when necessary, compresses color as WebP where supported and uses lossless PNG for data. An embedded set can use up to 24 MiB of encoded text. Use smaller source dimensions if you reach that limit.

The memory line estimates uncompressed RGBA plus mipmaps for active maps. One 1024 × 1024 map costs about 5.33 MiB even if its download is tiny. Start with packed ORM. On a coarse pointer or a viewport up to 600 CSS pixels wide, height stays in the file but uses no texture memory. The two 384 px starter sets are [CC0 maps from Poly Haven](../../ASSETS_CREDITS.md#studio-starter-texture-sets).

## Compare the lighting

The shelf's Red Brick Bond is on the left. The imported brick set is on the right. The two sides have different brick sizes and use the same light.

![Direct sun](studio-pbr/sun.png)
![Open shade](studio-pbr/shade.png)
![Warm local lamp](studio-pbr/lamp.png)

On both software WebGL 2 and software WebGPU the camera test drew the two boxes once each, plus one renderer resolve. After warm-up it compiled zero new render pipelines over 18 moving frames. The mapped surface added 3 textures on Phone (2.25 MiB) or 4 on High (3 MiB), including mipmaps. Those are resource counts for this fixture. A real device is still needed for frame times.

## Reproduce

```sh
npm test -- tests/studioPictures.test.ts tests/studioCoats.test.ts tests/projectArchive.test.ts tests/savedFormats.test.ts
ROADMAP_SHOTS=/tmp/studio-light node scripts/studio-pbr-room.mjs
npm run build:site
ROADMAP_SHOTS=/tmp/studio-gpu node scripts/studio-pbr.mjs --preview
ROADMAP_SHOTS=/tmp/studio-gl node scripts/studio-pbr.mjs --preview --webgl
```

The room loads a ZIP, checks the renderer and counts, then exercises a GLB slot and restores its original material. The editor test uses 390 × 844 touch and desktop layouts. It imports a set, remaps channels, saves a preset, undoes and redoes, reloads, publishes and checks the single file offline.
