import { decodeSignalToken, encodeSignalToken, generateRoomCode } from './rooms';

export type PairPhase =
  'idle' | 'gathering' | 'invited' | 'reply' | 'connecting' | 'playing' | 'left' | 'closed' | 'failed';
export interface PairSignal {
  kind: 'offer' | 'answer';
  id: string;
  sdp: string;
}

const limit = 32768;
const invalid = 'This link is incomplete. Copy the whole link and try again.';

// Bound both the input and the expanded data, even for a damaged or unrelated link.
async function transform(bytes: Uint8Array<ArrayBuffer>, expand: boolean) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(expand ? new DecompressionStream('deflate') : new CompressionStream('deflate'));
  const reader = stream.getReader();
  const result = new Uint8Array(limit);
  let pos = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result.subarray(0, pos);
    if (pos + value.length > limit) {
      await reader.cancel();
      throw Error(invalid);
    }
    result.set(value, pos);
    pos += value.length;
  }
}

function check(signal: PairSignal) {
  if (
    !signal ||
    (signal.kind !== 'offer' && signal.kind !== 'answer') ||
    typeof signal.id !== 'string' ||
    !/^[A-Z2-9]{12}$/.test(signal.id) ||
    typeof signal.sdp !== 'string' ||
    signal.sdp.length > limit ||
    !signal.sdp.startsWith('v=0\r\n') ||
    !/^m=application /m.test(signal.sdp) ||
    signal.sdp.match(/^m=/gm)?.length !== 1
  )
    throw Error(invalid);
  const candidates = signal.sdp.split(/\r?\n/).filter((line) => line.startsWith('a=candidate:'));
  if (!candidates.length || candidates.some((line) => !/ typ host(?: |$)/.test(line)))
    throw Error('No direct route. Put both devices on the same Wi-Fi and try again.');
  return signal;
}

/** The payload goes in a fragment. It is never part of an HTTP request. */
export async function pairLink(base: string, signal: PairSignal): Promise<string> {
  const url = new URL(base);
  url.search = '';
  const raw = encodeSignalToken(check(signal));
  let token = 'r' + raw;
  if (typeof CompressionStream !== 'undefined') {
    const data = await transform(new TextEncoder().encode(JSON.stringify(signal)), false);
    token =
      'z' +
      btoa(String.fromCharCode(...data))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
  }
  url.hash = 'pair1=' + token;
  return url.href;
}

/** Accept a full shared URL or just the fragment. Decode without opening any URL. */
export async function readPairLink(input: string): Promise<PairSignal> {
  const part = input.trim().split('#').pop()!;
  const match = /^pair1=([rz])([A-Za-z0-9_-]+)$/.exec(part);
  if (input.length > limit * 2 || !match) throw Error(invalid);
  let signal: PairSignal;
  try {
    if (match[1] === 'r') signal = decodeSignalToken<PairSignal>(match[2]);
    else {
      const bin = atob(match[2].replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      signal = JSON.parse(new TextDecoder().decode(await transform(bytes, true)));
    }
  } catch {
    throw Error(invalid);
  }
  return check(signal);
}

/** Complete ICE before sharing. There is no signaling transport to carry later candidates. */
async function gather(pc: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== 'complete')
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => end(false), 12000);
      const changed = () => {
        if (pc.iceGatheringState === 'complete') end(true);
        else if (pc.signalingState === 'closed') end(false);
      };
      function end(ok: boolean) {
        clearTimeout(timeout);
        pc.removeEventListener('icegatheringstatechange', changed);
        pc.removeEventListener('signalingstatechange', changed);
        if (ok) resolve();
        else reject(Error('Could not find a local route. Check Wi-Fi and invite again.'));
      }
      pc.addEventListener('icegatheringstatechange', changed);
      pc.addEventListener('signalingstatechange', changed);
      changed();
    });
  if (!pc.localDescription?.sdp) throw Error('The invitation closed. Start again.');
  return pc.localDescription.sdp;
}

/**
 * A single-use LAN data channel. Call invite on one device, join on the other,
 * and accept the returned link on the original instance. No storage, STUN or relay.
 */
export class LocalPair {
  private pc?: RTCPeerConnection;
  private channel?: RTCDataChannel;
  private id = '';
  private state: PairPhase = 'idle';
  private timer?: ReturnType<typeof setTimeout>;
  onPhase?: (phase: PairPhase) => void;
  onMessage?: (data: Uint8Array) => void;
  get phase() {
    return this.state;
  }
  get session() {
    return this.id;
  }
  private move(next: PairPhase) {
    if (this.state === next) return;
    this.state = next;
    this.onPhase?.(next);
  }
  private start(id: string) {
    if (this.state !== 'idle') throw Error('Leave the current room first.');
    const pc = (this.pc = new RTCPeerConnection({ iceServers: [] }));
    this.id = id;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.end(this.state === 'playing' ? 'left' : 'failed');
      if (pc.connectionState === 'closed') this.end('left');
    };
    this.move('gathering');
    return pc;
  }
  private attach(dc: RTCDataChannel) {
    if (!this.pc || this.channel || dc.label !== 'fresnel-pair') {
      dc.close();
      return;
    }
    this.channel = dc;
    dc.binaryType = 'arraybuffer';
    const opened = () => {
      if (this.channel !== dc) return;
      clearTimeout(this.timer);
      this.move('playing');
    };
    dc.onopen = opened;
    dc.onclose = () => this.end('left');
    dc.onerror = () => this.end(this.state === 'playing' ? 'left' : 'failed');
    dc.onmessage = ({ data }) => {
      if (this.channel === dc && data instanceof ArrayBuffer) this.onMessage?.(new Uint8Array(data));
    };
    if (dc.readyState === 'open') opened();
  }
  async invite(page: string): Promise<string> {
    const pc = this.start(generateRoomCode(12));
    try {
      this.attach(pc.createDataChannel('fresnel-pair'));
      const sdp = await gather(pc, await pc.createOffer());
      const link = await pairLink(page, { kind: 'offer', id: this.id, sdp });
      if (!this.pc) throw Error('Invitation closed.');
      this.move('invited');
      return link;
    } catch (e) {
      this.end('failed');
      throw e;
    }
  }
  async join(offer: string, page: string): Promise<string> {
    const signal = await readPairLink(offer);
    if (signal.kind !== 'offer') throw Error('Ask the host for an invitation link.');
    const pc = this.start(signal.id);
    try {
      pc.ondatachannel = (e) => this.attach(e.channel);
      await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
      const sdp = await gather(pc, await pc.createAnswer());
      const link = await pairLink(page, { kind: 'answer', id: this.id, sdp });
      if (!this.pc) throw Error('Invitation closed.');
      if (this.state !== 'playing') this.move('reply');
      return link;
    } catch (e) {
      this.end('failed');
      throw e;
    }
  }
  async accept(reply: string): Promise<void> {
    const signal = await readPairLink(reply);
    const pc = this.pc;
    if (!pc || this.state !== 'invited' || signal.kind !== 'answer' || signal.id !== this.id)
      throw Error('That reply belongs to another invitation. Check the original tab.');
    this.move('connecting');
    try {
      this.timer = setTimeout(() => this.end('failed'), 20000);
      await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
    } catch (e) {
      this.end('failed');
      throw e;
    }
  }
  send(data: Uint8Array): boolean {
    const dc = this.channel;
    if (!dc || dc.readyState !== 'open' || dc.bufferedAmount > 65536) return false;
    dc.send(data.slice().buffer);
    return true;
  }
  private end(reason: PairPhase) {
    const pc = this.pc;
    if (!pc) return;
    this.pc = undefined;
    clearTimeout(this.timer);
    this.channel?.close();
    this.channel = undefined;
    pc.close();
    this.move(reason);
  }
  close() {
    if (this.state === 'idle') this.move('closed');
    else this.end('closed');
  }
}
