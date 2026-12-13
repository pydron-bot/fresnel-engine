/**
 * Launch headless Chromium with a GPU stack that renders WebGPU and WebGL 2 on any Linux box (CI runners included),
 * using SwiftShader (CPU) for both.
 *
 * Why this is more than a few flags: Chromium's WebGPU canvas only keeps presenting when ANGLE runs on Vulkan
 * (`--use-angle=vulkan`; on ANGLE's GL SwiftShader backend the device is lost after the first frame). ANGLE's Vulkan
 * backend needs a Vulkan driver with surface extensions (VK_KHR_surface / VK_KHR_xcb_surface). Chromium ships one —
 * SwiftShader's ICD next to its executable — but the Vulkan loader prefers the system's registered drivers, and on
 * GitHub's Ubuntu runners those don't provide surfaces headless: ANGLE fails ("Extension not supported:
 * VK_KHR_surface"), the GPU process exits, and every WebGPU page loses its device. So the loader is pointed at
 * Chromium's bundled SwiftShader ICD explicitly (`VK_DRIVER_FILES`, and the older `VK_ICD_FILENAMES`).
 *
 * The full Chromium build (Playwright's `chromium` channel, new headless) is used because its directory holds the ICD.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const COMMON_ARGS = [
  '--enable-unsafe-webgpu',
  '--enable-unsafe-swiftshader',
  '--use-webgpu-adapter=swiftshader',
  '--enable-features=Vulkan',
  '--ignore-gpu-blocklist',
  '--autoplay-policy=no-user-gesture-required',
];

/** The SwiftShader Vulkan ICD manifest shipped next to Playwright's full Chromium, if present. */
export function bundledSwiftShaderIcd() {
  try {
    const icd = join(dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
    return existsSync(icd) ? icd : null;
  } catch {
    return null;
  }
}

/**
 * Launch a browser for GPU tests.
 * @param {'vulkan' | 'swiftshader'} angle ANGLE backend: 'vulkan' (needed for WebGPU canvases), or ANGLE's GL
 *   SwiftShader backend (enough for WebGL-only pages).
 * @param {{ extraArgs?: string[] }} [opts]
 */
export async function launchGpuBrowser(angle = 'vulkan', opts = {}) {
  const icd = bundledSwiftShaderIcd();
  const env = { ...process.env };
  if (icd) {
    env.VK_DRIVER_FILES = icd;
    env.VK_ICD_FILENAMES = icd;
  }
  return chromium.launch({
    channel: icd ? 'chromium' : undefined,
    headless: true,
    env,
    args: [
      ...COMMON_ARGS,
      `--use-angle=${angle}`,
      ...(angle === 'vulkan' ? ['--use-vulkan=swiftshader'] : []),
      ...(opts.extraArgs ?? []),
    ],
  });
}
