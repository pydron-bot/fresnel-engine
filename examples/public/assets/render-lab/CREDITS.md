# Render Lab assets — credits

These files are copied unchanged from Render Lab's `public/` folder and are used by the
`examples/render-lab/` demo (loaded through `setGpuAssetBase('../assets/render-lab/')`).

## Lee Perry-Smith head scan

`models/LeePerrySmith.glb`, `models/LeePerrySmith-col.{jpg,ktx2}`, `models/LeePerrySmith-norm.{jpg,ktx2}`

- Model and maps: **Lee Perry-Smith** head scan by **Infinite-Realities**
  (<https://www.infinite-realities.net/>), licensed under
  **Creative Commons Attribution 3.0** (<https://creativecommons.org/licenses/by/3.0/>).
- Obtained via the three.js examples (`examples/models/gltf/LeePerrySmith/`).
- The `.ktx2` versions are Basis Universal (UASTC) transcodes of the same maps.

## Textures

`textures/*.webp` and `textures-ktx2/*.ktx2` are Render Lab's own procedural / authored PBR textures
(terrain, plaza cobble, travertine, bark, leaves, grass blade, moss decal, tavern interior), with KTX2
(UASTC) transcodes.

## Basis Universal transcoder

`basis/basis_transcoder.{js,wasm}` — from three.js (`examples/jsm/libs/basis/`), Apache License 2.0
(Binomial LLC).
