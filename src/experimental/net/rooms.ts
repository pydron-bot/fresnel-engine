/**
 * Direct browser-to-browser rooms (`WebRTCRoomHost`, `WebRTCRoomClient`) with short room codes for `experimental/net`.
 *
 * Uses `RTCDataChannel` (`binaryType = 'arraybuffer'`) so raw `Uint8Array` packets plug straight into
 * `ReplicationServer` and `ReplicationClient`. Local tabs/windows pair automatically via `BroadcastChannelSignaling`
 * (zero server needed). Remote peers can plug in any `SignalingAdapter` or exchange compact copy/paste tokens via
 * {@link encodeSignalToken} / {@link decodeSignalToken} — no paid or public signaling server is baked in.
 */

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Generate a short human-readable room code (unambiguous uppercase letters + digits, e.g. `"K7M4XP"`). */
export function generateRoomCode(length = 6): string {
  const n = Math.max(4, Math.min(12, Math.floor(length)));
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < n; i++) out += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
  return out;
}

/** Normalize user-entered room codes (trim, uppercase, strip spaces/dashes). */
export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export interface RoomSignalMessage {
  room: string;
  from: string;
  to: string;
  kind: 'join' | 'offer' | 'answer' | 'ice' | 'leave';
  sdp?: string;
  candidate?: RTCIceCandidateInit;
}

export interface SignalingAdapter {
  send(msg: RoomSignalMessage): void;
  onMessage(cb: (msg: RoomSignalMessage) => void): () => void;
  close(): void;
}

/** Zero-server signaling between browser tabs/windows on the same origin, keyed by room code. */
export class BroadcastChannelSignaling implements SignalingAdapter {
  private readonly channel: BroadcastChannel;
  private readonly handlers = new Set<(msg: RoomSignalMessage) => void>();

  constructor(channelName = 'fresnel-rooms-v1') {
    this.channel = new BroadcastChannel(channelName);
    this.channel.onmessage = (ev: MessageEvent<RoomSignalMessage>) => {
      const msg = ev.data;
      if (!msg || typeof msg.room !== 'string' || typeof msg.kind !== 'string') return;
      for (const h of this.handlers) h(msg);
    };
  }

  send(msg: RoomSignalMessage): void {
    this.channel.postMessage(msg);
  }

  onMessage(cb: (msg: RoomSignalMessage) => void): () => void {
    this.handlers.add(cb);
    return () => this.handlers.delete(cb);
  }

  close(): void {
    this.handlers.clear();
    this.channel.close();
  }
}

/** Compact base64url encoder for manual copy/paste WebRTC SDP token exchange (zero server required). */
export function encodeSignalToken(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a token produced by {@link encodeSignalToken}. */
export function decodeSignalToken<T = unknown>(token: string): T {
  const b64 = token.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export interface WebRTCRoomOptions {
  /** Room code (normalized automatically). */
  room: string;
  /** Signaling transport (defaults to same-origin `BroadcastChannelSignaling`). */
  signaling?: SignalingAdapter;
  /** Optional STUN/TURN configuration (`[]` works for local windows / LAN with zero external servers). */
  iceServers?: RTCIceServer[];
}

export interface RoomPeerHandle {
  readonly id: string;
  send(bytes: Uint8Array): void;
  close(): void;
}

/** Host side: accepts peers joining `room` and bridges each `RTCDataChannel` to byte callbacks. */
export class WebRTCRoomHost {
  readonly room: string;
  readonly hostId = `host-${generateRoomCode(6)}`;
  private readonly signaling: SignalingAdapter;
  private readonly ownsSignaling: boolean;
  private readonly iceServers: RTCIceServer[];
  private readonly peers = new Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel | null }>();
  private readonly unsub: () => void;
  onPeerJoin: ((peer: RoomPeerHandle) => void) | null = null;
  onPeerLeave: ((peerId: string) => void) | null = null;
  onMessage: ((peerId: string, bytes: Uint8Array) => void) | null = null;

  constructor(opts: WebRTCRoomOptions) {
    this.room = normalizeRoomCode(opts.room);
    this.ownsSignaling = !opts.signaling;
    this.signaling = opts.signaling ?? new BroadcastChannelSignaling();
    this.iceServers = opts.iceServers ?? [];
    this.unsub = this.signaling.onMessage((msg) => {
      if (msg.room !== this.room || (msg.to !== this.hostId && msg.to !== '*')) return;
      void this.handleSignal(msg);
    });
  }

  private async handleSignal(msg: RoomSignalMessage): Promise<void> {
    if (msg.kind === 'join') {
      const peerId = msg.from;
      this.closePeer(peerId);
      const pc = new RTCPeerConnection({ iceServers: this.iceServers });
      const dc = pc.createDataChannel('fresnel-net', { ordered: true });
      dc.binaryType = 'arraybuffer';
      this.peers.set(peerId, { pc, dc });
      const handle: RoomPeerHandle = {
        id: peerId,
        send: (bytes) => {
          if (dc.readyState === 'open') dc.send(bytes.slice().buffer);
        },
        close: () => this.closePeer(peerId),
      };
      dc.onopen = () => this.onPeerJoin?.(handle);
      dc.onmessage = (ev) => {
        const bytes = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : new Uint8Array(ev.data as ArrayBufferLike);
        this.onMessage?.(peerId, bytes);
      };
      dc.onclose = () => this.closePeer(peerId);
      pc.onicecandidate = (ev) => {
        if (ev.candidate) this.signaling.send({ room: this.room, from: this.hostId, to: peerId, kind: 'ice', candidate: ev.candidate.toJSON() });
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.signaling.send({ room: this.room, from: this.hostId, to: peerId, kind: 'offer', sdp: offer.sdp });
      return;
    }
    const entry = this.peers.get(msg.from);
    if (!entry) return;
    if (msg.kind === 'answer' && msg.sdp) {
      await entry.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    } else if (msg.kind === 'ice' && msg.candidate) {
      await entry.pc.addIceCandidate(msg.candidate).catch(() => {});
    } else if (msg.kind === 'leave') {
      this.closePeer(msg.from);
    }
  }

  private closePeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this.peers.delete(peerId);
    try { entry.dc?.close(); } catch { /* */ }
    try { entry.pc.close(); } catch { /* */ }
    this.onPeerLeave?.(peerId);
  }

  get peerCount(): number {
    return this.peers.size;
  }

  close(): void {
    this.unsub();
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    if (this.ownsSignaling) this.signaling.close();
  }
}

/** Client side: joins `room` using the short room code and exposes raw byte `send`/`onMessage`. */
export class WebRTCRoomClient {
  readonly room: string;
  readonly clientId = `peer-${generateRoomCode(6)}`;
  private readonly signaling: SignalingAdapter;
  private readonly ownsSignaling: boolean;
  private readonly pc: RTCPeerConnection;
  private dc: RTCDataChannel | null = null;
  private hostId = '*';
  private readonly unsub: () => void;
  onOpen: (() => void) | null = null;
  onClose: (() => void) | null = null;
  onMessage: ((bytes: Uint8Array) => void) | null = null;

  constructor(opts: WebRTCRoomOptions) {
    this.room = normalizeRoomCode(opts.room);
    this.ownsSignaling = !opts.signaling;
    this.signaling = opts.signaling ?? new BroadcastChannelSignaling();
    this.pc = new RTCPeerConnection({ iceServers: opts.iceServers ?? [] });
    this.pc.ondatachannel = (ev) => {
      const dc = (this.dc = ev.channel);
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => this.onOpen?.();
      dc.onmessage = (m) => {
        const bytes = m.data instanceof ArrayBuffer ? new Uint8Array(m.data) : new Uint8Array(m.data as ArrayBufferLike);
        this.onMessage?.(bytes);
      };
      dc.onclose = () => this.onClose?.();
    };
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) this.signaling.send({ room: this.room, from: this.clientId, to: this.hostId, kind: 'ice', candidate: ev.candidate.toJSON() });
    };
    this.unsub = this.signaling.onMessage((msg) => {
      if (msg.room !== this.room || msg.to !== this.clientId) return;
      void this.handleSignal(msg);
    });
    this.signaling.send({ room: this.room, from: this.clientId, to: '*', kind: 'join' });
  }

  private async handleSignal(msg: RoomSignalMessage): Promise<void> {
    if (msg.kind === 'offer' && msg.sdp) {
      this.hostId = msg.from;
      await this.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.signaling.send({ room: this.room, from: this.clientId, to: this.hostId, kind: 'answer', sdp: answer.sdp });
    } else if (msg.kind === 'ice' && msg.candidate) {
      await this.pc.addIceCandidate(msg.candidate).catch(() => {});
    }
  }

  get connected(): boolean {
    return this.dc?.readyState === 'open';
  }

  send(bytes: Uint8Array): void {
    if (this.dc?.readyState === 'open') this.dc.send(bytes.slice().buffer);
  }

  close(): void {
    this.signaling.send({ room: this.room, from: this.clientId, to: this.hostId, kind: 'leave' });
    this.unsub();
    try { this.dc?.close(); } catch { /* */ }
    try { this.pc.close(); } catch { /* */ }
    if (this.ownsSignaling) this.signaling.close();
  }
}
