/** Compiles pipelines on a device of its own, one after another, so that the page finds them ready (`shaderBeside.ts`). */
import type { BesideAnswer, BesideDevice, PlainPipeline } from './shaderBeside';
import type { PipelineDescriptor, PipelineDevice } from './sharedPipelines';

type Gpu = { requestAdapter(): Promise<{ requestDevice(d: object): Promise<PipelineDevice> } | null> };
const here = self as unknown as { onmessage: ((e: MessageEvent<BesideDevice | PlainPipeline>) => void) | null; postMessage(m: BesideAnswer): void };
let device: Promise<PipelineDevice | undefined> | null = null;

here.onmessage = async ({ data }) => {
  if ('features' in data) {
    const gpu = (navigator as unknown as { gpu?: Gpu }).gpu;
    device = (async () => (await gpu?.requestAdapter())?.requestDevice({ requiredFeatures: data.features, requiredLimits: data.limits }))();
    device.catch(() => {});
    return;
  }
  let d: PipelineDevice | undefined;
  try {
    d = await device!;
    if (!d) throw new Error('no WebGPU in a worker');
  } catch (e) {
    return here.postMessage(`!${String(e)}`); // for good
  }
  try {
    const since = performance.now(), p = JSON.parse(data.state) as PipelineDescriptor, of = d;
    p.layout = of.createPipelineLayout({ bindGroupLayouts: data.groups.map((entries) => of.createBindGroupLayout({ entries })) });
    p.vertex.module = of.createShaderModule({ code: data.vertex });
    if (p.fragment && data.fragment !== null) p.fragment.module = of.createShaderModule({ code: data.fragment });
    await of.createRenderPipelineAsync(p);
    here.postMessage(performance.now() - since);
  } catch (e) {
    here.postMessage(String(e)); // this one alone
  }
};
