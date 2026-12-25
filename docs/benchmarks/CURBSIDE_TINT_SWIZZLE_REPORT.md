# Curbside Hyper-Impostor Tint IR Crash — Root-Cause Report

- **Date:** 2026-12-23
- **GPU:** NVIDIA Quadro P1000 (`nvidia` / `pascal`, Vulkan backend via `xvfb-run -a`, `headless: false`)
- **Failing browser:** Chromium `153.0.8010.12` (Playwright `chromium-1243`)
- **Fixed browser:** Google Chrome for Testing `159.0.8154.112` (same machine, same Quadro P1000 Vulkan adapter)
- **Error:**
  ```text
  GPUPipelineError: An error occurred while generating Tint IR
  error: swizzle view instruction still has usages after lowering
   - While initializing [RenderPipeline "renderPipeline_hyper-impostor:oak_364"]
  ```
- **Captured WGSL (not modified in engine/Curbside — findings only):**
  - Full vertex shader: [curbside-hyper-impostor-oak.vert.wgsl](curbside-hyper-impostor-oak.vert.wgsl) (`9,517` bytes)
  - Full fragment shader: [curbside-hyper-impostor-oak.frag.wgsl](curbside-hyper-impostor-oak.frag.wgsl) (`20,071` bytes)
  - Minimal repro fragment shader: [curbside-hyper-impostor-minimal.wgsl](curbside-hyper-impostor-minimal.wgsl) (`6` lines)

## 1. Where It Reproduced

1. Small page (`examples/features/hyper-foliage/index.html?scene=arboretum&tier=high&backend=webgpu`): also hit the same Tint IR error on `renderPipeline_MeshStandardNodeMaterial_38` (not `hyper-impostor`, which was not rendered in the initial camera view within 20 s).
2. Live Curbside (`https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&fresneldev=1`): reproduced all 4 failures immediately (`renderPipeline_hyper-impostor:oak_364`, `birch_370`, `spruce_376`, `maple_382`). Vertex and fragment modules for `oak_364` were captured by wrapping `GPUDevice.prototype.createShaderModule` and `createRenderPipelineAsync` before page load.

## 2. Exact Trigger in `fragment_hyper-impostor:oak`

There are three nested-swizzle sites in `curbside-hyper-impostor-oak.frag.wgsl`:
- Lines **242–243**: `floor( fragCoord.xy.x )`, `floor( fragCoord.xy.y )` (from `bayer4(screenCoordinate.xy)`)
- Lines **433–434**: `( ( nodeVar49.xy.x * 2.0 ) - 1.0 )`, `( ( nodeVar49.xy.y * 2.0 ) - 1.0 )` (from `decodeHemi(nd.xy)` at `src/webgpu/foliage/hyperTrees.ts:1033`, where `nd` is `.toVar()` → `var<private> nodeVar49 : vec4<f32>`)
- Lines **519–520**: `( ... ).xy.x`, `( ... ).xy.y` (from `decodeHemi(nd.xy)` at `src/webgpu/foliage/hyperTrees.ts:1067`, where `nd` is an un-stored expression rvalue)

Exhaustive patch ablation on Chromium `153.0.8010.12` (replacing `.xy.x`/`.xy.y` with `.x`/`.y`):

| Variant | Chromium 153.0.8010.12 | Chrome 159.0.8154.112 |
|---|---|---|
| `full_original` | **FAIL** | PASS |
| `full_fix_bayer_only` (242–243) | **FAIL** | PASS |
| `full_fix_433_only` (433–434) | **PASS** | PASS |
| `full_fix_519_only` (519–520) | **FAIL** | PASS |
| `full_fix_bayer_433` | **PASS** | PASS |
| `full_fix_bayer_519` | **FAIL** | PASS |
| `full_fix_433_519` | **PASS** | PASS |
| `full_fix_all_three` | **PASS** | PASS |

**Confirmed:** Lines **433–434** (`decodeHemi(nd.xy)` on `var<private> nodeVar49` at `src/webgpu/foliage/hyperTrees.ts:1033`) are the **sole** trigger in the oak hyper-impostor shader.

## 3. Minimal Repro & Exact Tint IR Rule

Smallest failing fragment shader ([curbside-hyper-impostor-minimal.wgsl](curbside-hyper-impostor-minimal.wgsl)):

```wgsl
var<private> v: vec4<f32>;
@fragment
fn main(@builtin(position) fragCoord: vec4<f32>) -> @location(0) vec4<f32> {
  v = fragCoord;
  return vec4<f32>(v.xy.x, 0.0, 0.0, 1.0);
}
```

Matrix comparing memory-backed variables vs value expressions on the exact same Quadro P1000 GPU:

| Case | Chromium 153.0.8010.12 | Chrome 159.0.8154.112 |
|---|---|---|
| `var<private> v: vec4<f32>; v.xy.x` | **FAIL** | PASS |
| `var<function> v: vec4<f32>; v.xy.x` | **FAIL** | PASS |
| `var<uniform> u: U; u.v.xy.x` | **FAIL** | PASS |
| `var<private> v: vec3<f32>; v.xy.x` | **FAIL** | PASS |
| `var<private> v: vec4<f32>; v.xyz.x` | **FAIL** | PASS |
| `var<private> v: vec4<f32>; v.xy.yx` (vector second swizzle) | PASS | PASS |
| `var<private> v: vec4<f32>; let a = v.xy; a.x` (load into `let`) | PASS | PASS |
| `var<private> v: vec4<f32>; v.x` | PASS | PASS |
| `let v: vec4<f32> = p; v.xy.x` | PASS | PASS |
| `@builtin(position) p: vec4<f32>; p.xy.x` | PASS | PASS |
| `(a + b).xy.x` / `textureSampleLevel(...).xy.x` | PASS | PASS |

## 4. Conclusion

The bug is an upstream **Dawn/Tint IR lowering bug present in Chromium `153.0.8010.12` and fixed by Chrome `159.0.8154.112`**: extracting a **single scalar component** (`.x`/`.y`/etc.) from a **multi-component swizzle** (`.xy`/`.xyz`) of **any pointer/memory-backed variable** (`var<private>`, `var<function>`, or `var<uniform>`) leaves a dangling swizzle view instruction in Tint IR.

- Your guess (`decodeHemi(nd.xy)` in `src/webgpu/foliage/hyperTrees.ts:1033` where `nd` is `.toVar()`) was **exact**.
- Passing `nd` instead of `nd.xy` (so `decodeHemi` reads `nd.x` / `nd.y` directly — or passing `nd.x, nd.y` scalars, avoiding `.xy` on a stored variable) eliminates the bug on Chromium 153 as well as newer Chrome.
- No engine or Curbside files were modified.
