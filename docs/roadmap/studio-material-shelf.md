# Studio material shelf

See [your own textures and physical settings](studio-pbr.md) for ZIP import, map assignments and the **More** controls.

Open a scene or a tiled world in Studio. Add a box from **Tree → +**, select it, and open **Inspect → Material shelf**. The shelf frames the selected object. On a phone the view stays above the controls.

1. Choose **Front** and **Stone**. Tap **Carrara Marble**. Only the front changes. Move **Wetness** to 68%. Wear, dust and frost work the same way. The four values run from 0 to 100 percent.
2. Enter a name and tap **Save & apply**. Open **Saved in project** on another object to reuse that recipe. **Apply** alone changes the current object. **Cancel** discards the preview. One **Undo** reverses the entire edit, including a newly saved copy.
3. To paint a part directly, choose **Pick on drop** and drag **Red Brick Bond** up to the face. Dragging commits immediately. **Whole object** replaces all part overrides. **Original** restores the selected slot's source material, even when the rest of the object is painted. On the whole object it clears all shelf assignments.
4. Try **Play** or **Project → Publish game → Single file**. The game carries the recipes and layers on the objects. A later change to the project library leaves those copies intact.

[Phone shelf](studio-materials/phone-shelf.png) · [After a drop](studio-materials/phone-drop.png) · [Offline game](studio-materials/phone-offline.png)

## Rim light

Choose a finish, then open **Edit a copy → Rim light**. Turn it on and compare **Noon** and **Night**. **Scene** restores your lighting, as does closing the shelf. For a soft warm edge, try a pale amber color, strength 0.33 and width 7.5. Move width left for a broader glow or right for a narrow line. The edge glows even in dark corners, so keep strength low for a realistic look.

**Copy rim** remembers just these settings in the current tab. Return to the shelf, choose a different finish, then open **Edit a copy → Rim light → Paste rim**. Its texture and other settings stay intact. Use **Apply** for this object or **Save & apply** to keep a named finish. Undo, reopening the project and publishing a single-file game all preserve the setting.

[Phone controls](../proof/j327/controls.png) · [Figure and crate at noon and night](../proof/j327/rim.jpg)

## Storage and rendering

A surface can hold an optional list of coats. The empty part key covers the whole object. More specific keys identify a box face or a mesh by its child path and material index. For example, `0:4` is a box front. On models, reordering meshes or material slots in an external tool can change what a key addresses. Load the model before painting it. The picker targets visible meshes, excluding child scene objects, lights and placeholders. Each object owns its new materials. It never writes to the shared model catalog.

Projects without coats keep their previous representation. Named copies use Studio's material documents. The thumbnails show the base recipes. View changes to individual layers on the selected object. The shaders use metres for patterns and lookup-table scattering for translucent solids. The shelf adds no blur pass.

## Checks

- `npm test -- tests/studioCoats.test.ts tests/materialsShelf.test.ts tests/subsurface.test.ts`
- `node scripts/studio-materials-smoke.mjs` exercises 390 × 844 touch, inspects pixels, reopens the project, and runs the published file offline. Use `--webgl` for the WebGL 2 fallback. Use `--preview` after building the site.
- After changing recipes, run `node scripts/studio-materials-sheet.mjs` to render and check the 44 previews in one atlas. Studio downloads the compressed sheet when opening the shelf. Only selected finishes need live shaders.

The optional rim applies to the completed surface. It adds to existing glow. With the switch off, the material has no rim feature. Once on, color, strength and width change live through uniforms.

- `node scripts/studio-rim-smoke.mjs` uses touch, copies a rim to a second material and checks the downloaded game offline.
- `node scripts/studio-rim-sheet.mjs` checks both subjects at noon and night and counts pipeline builds while changing soft to strong. The proof uses the same coating code as the editor, with a fixed camera on test geometry.
- Repeat with `--webgl` for WebGL 2. Set `ROADMAP_SHOTS` to an output directory to keep the pictures.
