import { describe, expect, it, vi } from 'vitest';
import { LocalPair, pairLink, readPairLink, type PairSignal } from '../src/experimental/net/localPair';
import { encodeSignalToken } from '../src/experimental/net/rooms';
const base = 'https://example.org/studio/rooms.html?other=gone#old';
const signal: PairSignal = {
  id: 'ABCDEFGH2345',
  kind: 'offer',
  sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 123 host.local 1234 typ host\r\n',
};

describe('direct room invitations', () => {
  it('only puts the payload in the fragment, strips query and returns every candidate', async () => {
    const link = await pairLink(base, signal);
    expect(link.split('#')[0]).toBe('https://example.org/studio/rooms.html');
    expect(await readPairLink(link)).toEqual(signal);
    expect(await readPairLink(new URL(link).hash)).toEqual(signal);
    expect(await readPairLink('pair1=r' + encodeSignalToken(signal))).toEqual(signal);
  });
  it.each(['', 'pair1=zabcd', 'pair1=r' + encodeSignalToken({ id: 1 }), 'pair1=r' + 'a'.repeat(66000)])(
    'rejects invalid input',
    async (bad) => {
      await expect(readPairLink(bad)).rejects.toThrow();
    },
  );
  it.each(['m=audio', 'm=video', 'm=application'])('refuses extra media or data sections', async (media) => {
    await expect(pairLink(base, { ...signal, sdp: signal.sdp + media + ' 9 UDP\r\n' })).rejects.toThrow();
  });
  it('requires a direct candidate and accepts no relayed routes', async () => {
    await expect(
      pairLink(base, { ...signal, sdp: signal.sdp.replace('typ host', 'typ relay') }),
    ).rejects.toThrow();
    await expect(pairLink(base, { ...signal, sdp: signal.sdp.split('a=candidate')[0] })).rejects.toThrow();
  });
  it('bounds the size after decompression', async () => {
    const zip = new CompressionStream('deflate');
    const packed = new Response(new Blob(['a'.repeat(100000)]).stream().pipeThrough(zip)).arrayBuffer();
    await expect(readPairLink('pair1=z' + Buffer.from(await packed).toString('base64url'))).rejects.toThrow();
  });
  it('can reject a wrong reply without consuming the offer, and closes once', async () => {
    const close = vi.fn();
    class Fake {
      iceGatheringState = 'complete';
      localDescription = signal;
      createDataChannel() {
        return { label: 'fresnel-pair', close };
      }
      async createOffer() {
        return signal;
      }
      async setLocalDescription() {}
      close() {}
    }
    vi.stubGlobal('RTCPeerConnection', Fake);
    try {
      const host = new LocalPair();
      await host.invite(base);
      expect(host.phase).toBe('invited');
      const answer = await pairLink(base, { ...signal, kind: 'answer' });
      await expect(host.accept(answer)).rejects.toThrow(/another/);
      expect(host.phase).toBe('invited');
      host.close();
      host.close();
      expect(host.phase).toBe('closed');
      expect(close).toHaveBeenCalledTimes(1);
      expect(host.send(new Uint8Array(1))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
