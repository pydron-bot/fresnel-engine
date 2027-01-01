/**
 * Effects the browser has no node for, worked out sample by sample in an `AudioWorklet`. The code is loaded when the
 * first one is made; until then, and where there are no worklets (an old browser, a page that isn't https), the sound
 * goes past unchanged.
 */
import { Rack, type SoundEffect } from './rack';

/** What works on the samples. It makes nothing while it runs. */
export interface Kernel {
  /** `side` is what it listens to instead, or empty. */
  process(input: Float32Array[], output: Float32Array[], side: Float32Array[]): void;
  set(options: Record<string, number>): void;
  /** What it does to the level now, dB. */
  reduction(): number;
  /** How much later the sound comes out, samples. */
  latency(): number;
}
/** Everything a set of kernels needs stands inside: its text is sent to the audio thread. */
export type Kernels = () => Record<string, (rate: number, channels: number) => Kernel>;

/** The audio thread's side. Its text is sent too. */
function register(name: string, kernels: Kernels): void {
  const scope = globalThis as unknown as {
    sampleRate: number;
    AudioWorkletProcessor: new () => { port: MessagePort };
    registerProcessor(name: string, processor: unknown): void;
  };
  const make = kernels();
  scope.registerProcessor(name, class extends scope.AudioWorkletProcessor {
    kernel: Kernel;
    alive = true;
    tell = false;
    count = 0;
    constructor(node: { processorOptions: { kernel: string; options: Record<string, number> } }) {
      super();
      const { kernel, options } = node.processorOptions;
      // Without a name it was only asked whether it is there.
      this.alive = kernel in make;
      this.kernel = (make[kernel] ?? Object.values(make)[0])(scope.sampleRate, 2);
      this.kernel.set(options);
      this.port.onmessage = ({ data }) => {
        if (data === 'end') this.alive = false;
        else if (data === 'tell') this.tell = true;
        else this.kernel.set(data);
      };
    }
    process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
      if (inputs[0].length > 0) this.kernel.process(inputs[0], outputs[0], inputs[1] ?? []);
      if (this.tell && (this.count = (this.count + 1) % 12) === 0) this.port.postMessage(this.kernel.reduction());
      return this.alive;
    }
  });
}

const loaded = new WeakMap<BaseAudioContext, Map<string, Promise<boolean>>>();

function load(context: BaseAudioContext, name: string, kernels: Kernels): Promise<boolean> {
  let all = loaded.get(context);
  if (!all) loaded.set(context, (all = new Map()));
  let one = all.get(name);
  if (!one) {
    one = (async () => {
      if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
      // Some builds wrap the names of functions in a helper of theirs, which isn't over there. (One that shortens names
      // as well calls it something else: `keepNames` together with `minify` in esbuild. There the check below says no.)
      const text = `const __name=(f)=>f;(${register})(${JSON.stringify(name)},${kernels})`;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
        // A module that fell over counts as loaded in some browsers. This throws then.
        new AudioWorkletNode(context, name, { processorOptions: { kernel: '', options: {} } }).port.close();
        return true;
      } catch (e) {
        console.warn(`[audio] "${name}" can't be loaded, so its effects do nothing:`, e);
        return false;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    all.set(name, one);
  }
  return one;
}

export class WorkletEffect implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  /** Is it at work? False where the browser has no worklets. */
  readonly ready: Promise<boolean>;
  private readonly rack: Rack;
  private node: AudioWorkletNode | null = null;
  private side: AudioNode | null = null;
  private asked = false;
  private down = 0;
  private gone = false;

  constructor(context: BaseAudioContext, module: string, kernels: Kernels, kernel: string, private options: Record<string, number>) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.rack = new Rack(context, this.input, this.output);
    this.ready = load(context, module, kernels).then((ok) => {
      if (!ok || this.gone) return false;
      const node = (this.node = new AudioWorkletNode(context, module, {
        numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
        processorOptions: { kernel, options: this.options },
      }));
      node.port.onmessage = ({ data }) => (this.down = data as number);
      if (this.asked) node.port.postMessage('tell');
      this.side?.connect(node, 0, 1);
      this.rack.add({
        input: node, output: node,
        dispose: () => {
          node.port.postMessage('end');
          node.port.close();
          node.disconnect();
        },
      });
      return true;
    });
  }

  protected tellKernel(options: Record<string, number>): void {
    this.options = { ...this.options, ...options };
    this.node?.port.postMessage(options);
  }

  /** Listen to this instead of what goes through; null for itself again. */
  protected listenTo(side: AudioNode | null): void {
    if (side === this.side) return;
    if (this.node) this.side?.disconnect(this.node);
    this.side = side;
    if (this.node) side?.connect(this.node, 0, 1);
  }

  /** What it does to the level now, dB, 0 or less for most. Told about 30 times a second from the first time it is asked. */
  get reduction(): number {
    if (!this.asked) this.node?.port.postMessage('tell');
    this.asked = true;
    return this.down;
  }

  dispose(): void {
    this.gone = true;
    if (this.node) this.side?.disconnect(this.node);
    this.rack.dispose();
    this.output.disconnect();
  }
}
