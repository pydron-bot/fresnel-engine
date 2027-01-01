/** One shader, made beside the page (`shaders.ts`). Answers with how long it took, ms, or why not. */
import { compile, gpuOf, type Page } from './shaders';

const here = self as unknown as { onmessage: ((e: MessageEvent<Page>) => void) | null; postMessage(m: number | string): void };
here.onmessage = async ({ data }) => {
  try {
    const device = await (await gpuOf()?.requestAdapter())?.requestDevice();
    here.postMessage(device ? await compile(device, data) : 'no WebGPU in a worker');
  } catch (e) {
    here.postMessage(String(e));
  }
};
