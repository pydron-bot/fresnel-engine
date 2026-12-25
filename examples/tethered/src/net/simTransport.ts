// In-memory latency / jitter / packet-loss transport simulator for testing
// Phase 5 authoritative multi-human netcode deterministically in Vitest.

import { Rng } from '../sim/rng.ts';

export interface LinkProfile {
  /** One-way base latency in ms (RTT ≈ 2 × latencyMs). */
  latencyMs: number;
  /** Uniform random jitter added to each packet (±jitterMs / 2). */
  jitterMs?: number;
  /** Probability [0..1] of dropping each packet. */
  loss?: number;
  seed?: number;
}

interface InFlight {
  deliverAt: number;
  bytes: Uint8Array;
  to: (bytes: Uint8Array) => void;
}

export class SimNetwork {
  nowMs = 0;
  private queue: InFlight[] = [];
  private rng: Rng;
  totalBytes = 0;
  droppedPackets = 0;
  deliveredPackets = 0;

  private profile: LinkProfile;
  constructor(profile: LinkProfile) {
    this.profile = profile;
    this.rng = new Rng(profile.seed ?? 42);
  }

  send(bytes: Uint8Array, to: (bytes: Uint8Array) => void): void {
    this.totalBytes += bytes.byteLength;
    if (this.profile.loss && this.rng.next() < this.profile.loss) {
      this.droppedPackets++;
      return;
    }
    const jit = this.profile.jitterMs ? (this.rng.next() - 0.5) * this.profile.jitterMs : 0;
    const delay = Math.max(0, this.profile.latencyMs + jit);
    this.queue.push({ deliverAt: this.nowMs + delay, bytes: bytes.slice(), to });
  }

  advance(dtMs: number): void {
    this.nowMs += dtMs;
    const due: InFlight[] = [];
    const rest: InFlight[] = [];
    for (const pkt of this.queue) {
      if (pkt.deliverAt <= this.nowMs) due.push(pkt);
      else rest.push(pkt);
    }
    this.queue = rest;
    due.sort((a, b) => a.deliverAt - b.deliverAt);
    for (const pkt of due) {
      this.deliveredPackets++;
      pkt.to(pkt.bytes);
    }
  }
}
