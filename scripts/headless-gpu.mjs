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
 *
 * `FRESNEL_GPU=1` runs the same check in a visible window on the machine's own Vulkan driver (on a Linux box without a
 * desktop, under `xvfb-run -a`). Speed only means something there.
 */
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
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

/** Checks run on the machine's own GPU, in a window. */
export const realGpu = process.env.FRESNEL_GPU === '1';

/**
 * `deviceScaleFactor` for checks that never look at the pixels: the page keeps its layout and draws a quarter of them,
 * which in software is most of a frame's cost. Full size on a real GPU and when a check saves its screenshots.
 */
export const checkScale = realGpu || process.env.ROADMAP_SHOTS ? 1 : 0.5;

/**
 * Playwright launch options for GPU tests (also for `launchPersistentContext`).
 * @param {'vulkan' | 'swiftshader'} angle ANGLE backend: 'vulkan' (needed for WebGPU canvases), or ANGLE's GL
 *   SwiftShader backend (enough for WebGL-only pages).
 * @param {{ extraArgs?: string[] }} [opts] A switch given twice counts the last time, so these win.
 */
export function gpuLaunchOptions(angle = 'vulkan', { extraArgs = [] } = {}) {
  if (realGpu) {
    return {
      headless: false,
      args: [
        '--enable-unsafe-webgpu',
        '--use-angle=vulkan',
        '--enable-features=Vulkan,VulkanFromANGLE',
        '--disable-features=Vaapi,VaapiVideoDecoder',
        ...extraArgs,
      ],
    };
  }
  const icd = bundledSwiftShaderIcd();
  const env = { ...process.env };
  if (icd) {
    env.VK_DRIVER_FILES = icd;
    env.VK_ICD_FILENAMES = icd;
  }
  return {
    channel: icd ? 'chromium' : undefined,
    headless: true,
    env,
    args: [
      ...COMMON_ARGS,
      `--use-angle=${angle}`,
      ...(angle === 'vulkan' ? ['--use-vulkan=swiftshader'] : []),
      ...extraArgs,
    ],
  };
}

/**
 * Launch a browser for GPU tests; see `gpuLaunchOptions`. With CHECK_RESULTS=dir, closing it first saves what each open
 * page shows: after a failure in CI, that picture is what there is to go on.
 */
export async function launchGpuBrowser(angle = 'vulkan', opts = {}) {
  const browser = await chromium.launch(gpuLaunchOptions(angle, opts));
  const dir = process.env.CHECK_RESULTS;
  if (dir) {
    const close = browser.close.bind(browser);
    browser.close = async () => {
      const pages = browser.contexts().flatMap((context) => context.pages());
      const name = basename(process.argv[1] ?? 'check', '.mjs');
      await Promise.all(pages.map((page, i) => page.screenshot({ path: join(dir, `${name}-${i + 1}.png`), timeout: 20_000 }).catch(() => {})));
      await close();
    };
  }
  return browser;
}
