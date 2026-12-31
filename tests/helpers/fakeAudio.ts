/** A stand-in for Web Audio that keeps the clock where a test puts it and notes every sound started and every automation. */

export class FakeParam {
  events: { kind: 'set' | 'ramp' | 'target' | 'hold'; value: number; at: number; tc?: number }[] = [];
  constructor(public value = 0) {}
  setValueAtTime(value: number, at: number): this { this.events.push({ kind: 'set', value, at }); return this; }
  linearRampToValueAtTime(value: number, at: number): this { this.events.push({ kind: 'ramp', value, at }); return this; }
  exponentialRampToValueAtTime(value: number, at: number): this { return this.linearRampToValueAtTime(value, at); }
  setTargetAtTime(value: number, at: number, tc = 0): this { this.events.push({ kind: 'target', value, at, tc }); return this; }
  setValueCurveAtTime(): this { return this; }
  cancelScheduledValues(at: number): this { this.events = this.events.filter((e) => e.at < at); return this; }
  /** The value at `t` as a real one would work it out. */
  at(t: number): number {
    let v = this.value, from = 0;
    let target: { to: number; tc: number; at: number; v: number } | null = null;
    const list = [...this.events].sort((a, b) => a.at - b.at);
    for (const e of list) {
      if (e.kind === 'ramp') {
        if (e.at <= t) { v = e.value; from = e.at; target = null; }
        else { v += ((e.value - v) * (t - from)) / Math.max(1e-9, e.at - from); return v; }
        continue;
      }
      if (e.at > t) break;
      if (target) v = target.to + (target.v - target.to) * Math.exp(-(e.at - target.at) / Math.max(1e-9, target.tc));
      target = null;
      if (e.kind === 'set') v = e.value;
      else if (e.kind === 'target') target = { to: e.value, tc: e.tc!, at: e.at, v };
      from = e.at;
    }
    if (target) v = target.to + (target.v - target.to) * Math.exp(-(t - target.at) / Math.max(1e-9, target.tc));
    return v;
  }
}

export interface FakeNode {
  kind: string;
  to: Set<unknown>;
  [k: string]: unknown;
}

export class FakeAudio {
  currentTime = 0;
  sampleRate = 48000;
  state = 'running';
  /** Every source started: when, on what node. */
  started: { at: number; node: FakeNode }[] = [];
  nodes: FakeNode[] = [];
  destination = this.node('destination');

  node(kind: string, params: Record<string, number> = {}): FakeNode {
    const node: FakeNode = { kind, to: new Set() };
    for (const [k, v] of Object.entries(params)) node[k] = new FakeParam(v);
    node.connect = (to: unknown) => { node.to.add(to); return to; };
    node.disconnect = (to?: unknown) => { if (to) node.to.delete(to); else node.to.clear(); };
    node.start = (at = 0) => this.started.push({ at, node });
    node.stop = (at?: number) => { node.stoppedAt = at ?? this.currentTime; };
    node.setPeriodicWave = () => {};
    node.addEventListener = () => {};
    this.nodes?.push(node);
    return node;
  }
  createGain = () => this.node('gain', { gain: 1 });
  createOscillator = () => this.node('oscillator', { frequency: 440, detune: 0 });
  createBufferSource = () => this.node('buffer', { playbackRate: 1, detune: 0 });
  createBiquadFilter = () => this.node('biquad', { frequency: 350, Q: 1, gain: 0, detune: 0 });
  createDelay = () => this.node('delay', { delayTime: 0 });
  createStereoPanner = () => this.node('panner', { pan: 0 });
  createPanner = () => this.node('head', { positionX: 0, positionY: 0, positionZ: 0 });
  createDynamicsCompressor = () => this.node('compressor', { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 });
  createWaveShaper = () => this.node('shaper');
  createConvolver = () => this.node('convolver');
  createChannelMerger = () => this.node('merger');
  createChannelSplitter = () => this.node('splitter');
  createPeriodicWave = () => ({});
  createBuffer = (channels: number, length: number, sampleRate: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate, numberOfChannels: channels, duration: length / sampleRate, getChannelData: (c: number) => data[c], copyToChannel: (d: Float32Array, c: number) => data[c].set(d) };
  };
  suspend = async (): Promise<void> => {};
  resume = async (): Promise<void> => {};
  close = async (): Promise<void> => {};

  /** Every automation asked of any param so far. */
  get automations(): number {
    let n = 0;
    for (const node of this.nodes) for (const k in node) if (node[k] instanceof FakeParam) n += (node[k] as FakeParam).events.length;
    return n;
  }

  /** This, where a real one is asked for. */
  get context(): AudioContext {
    return this as unknown as AudioContext;
  }
  /** Can `node`'s sound reach `to`? */
  reaches(node: FakeNode, to: unknown, seen = new Set<unknown>()): boolean {
    if (node === to) return true;
    if (seen.has(node) || !(node.to instanceof Set)) return false;
    seen.add(node);
    return [...node.to].some((n) => this.reaches(n as FakeNode, to, seen));
  }
}
