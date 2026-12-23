// Runs the repo's headed browser scripts on this machine's software GPU.
import { createRequire } from 'node:module';
import { bundledSwiftShaderIcd } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { chromium } from '/home/runner/work/fresnel-engine/fresnel-engine/node_modules/playwright/index.mjs';
const launch = chromium.launch.bind(chromium);
const icd = bundledSwiftShaderIcd();
chromium.launch = (o = {}) => launch({ ...o, headless: true, channel: 'chromium', env: { ...process.env, VK_DRIVER_FILES: icd, VK_ICD_FILENAMES: icd }, args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-angle=vulkan', '--use-vulkan=swiftshader'] });
