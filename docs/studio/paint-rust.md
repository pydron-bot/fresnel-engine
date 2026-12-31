# Keep rust visible on a phone

Decide which parts of the Old pickup finish matter at a distance. Try the order here, then paint it on a mesh in [Studio](../../examples/studio/home.html).

## Compare two settings

1. Choose **Run on this page**. With **Preview** set to **High**, both rust and steel appear above the paint.
2. Choose **Phone**. Only the first visible overlay remains. Set **First overlay** to **Steel**. Now the rust is gone.
3. Put **Rust** first again. Slide **Rust amount (%)** to zero. Steel takes its place until you turn the rust back up.

The strip shows which materials the renderer uses. It does not draw their textures. High can draw up to three overlays. Hidden layers and those set to zero stay in the file without taking a slot.

## Paint a patch

Select an object in a Studio scene. Open **Material shelf → Layers** and choose **Old pickup**. Move rust to the top with the arrows. Choose **Paint by hand** and draw on the mask pad. Press **Apply** to keep the change.

If the same patch appears on several faces, they share texture coordinates. Select a single part first. See [Layered surfaces](../roadmap/layered-materials.md) for pictures on both settings and the cost of baking a finish.
