import { createBayAuthority, type BayAuthorityReceipt } from '../../src/experimental/bayAuthority';

interface Frame {
  due: number;
  x: number;
  travel: number;
  revision: number;
}
interface Reply extends Frame {
  receipt: BayAuthorityReceipt;
}

/** Ordered loopback model. One input every 100 ms, symmetric transport delay, 10 ms clock. */
export function createCrossing() {
  let receiver = createBayAuthority();
  let now = 0,
    lag = 320,
    x = 0,
    accepted = 0,
    direction = 1,
    travel = 0,
    revision = 0,
    offlineUntil = 0;
  let corrections = 0,
    acks = 0,
    lastChange = 0,
    resumes = 0;
  let event = 'Tracking',
    eventUntil = 0;
  const outbound: Frame[] = [],
    inbound: Reply[] = [];
  function note(label: string) {
    event = label;
    eventUntil = now + 1450;
  }
  const clamp = (n: number) => Math.max(-40, Math.min(40, n));
  function deliver(queue: Frame[]) {
    return Math.max(now + lag / 2, queue.at(-1)?.due ?? 0);
  }
  return {
    lag(ms: number) {
      if (!Number.isFinite(ms) || ms < 0 || ms > 1200) throw RangeError('Invalid delay');
      lag = ms;
    },
    jump() {
      if (offlineUntil) return;
      revision++;
      x += x > 0 ? -24 : 24;
      note('Jump predicted');
    },
    drop() {
      if (offlineUntil) return;
      outbound.length = inbound.length = 0;
      offlineUntil = now + 1800;
      revision++;
    },
    tick() {
      if (now === 0 && !offlineUntil) outbound.push({ due: lag / 2, x: 0, travel: 0, revision: 0 });
      now += 10;
      const next = clamp(x + direction * 0.12);
      travel += next - x;
      x = next;
      if (Math.abs(x) >= 40) direction *= -1;
      if (offlineUntil) {
        if (now < offlineUntil) return;
        offlineUntil = 0;
        receiver = createBayAuthority({ x: accepted, z: 0 });
        note('Reconnecting');
      }
      if (now % 100 === 0) outbound.push({ due: deliver(outbound), x, travel, revision });
      while (outbound.length && outbound[0].due <= now) {
        const sent = outbound.shift()!;
        const receipt = receiver.accept({ x: sent.x, z: 0 }, now);
        accepted = receipt.x;
        inbound.push({ ...sent, due: deliver(inbound), receipt });
      }
      while (inbound.length && inbound[0].due <= now) {
        const reply = inbound.shift()!;
        acks++;
        if (reply.receipt.resumed) resumes++;
        if (!reply.receipt.limited || reply.revision !== revision) continue;
        // Reapply movement since the corrected packet. Older in-flight replies cannot undo a newer fix.
        const corrected = clamp(reply.receipt.x + travel - reply.travel);
        lastChange = Math.abs(corrected - x);
        x = corrected;
        revision++;
        corrections++;
        note(reply.receipt.resumed ? 'Rejoined' : 'Corrected');
      }
    },
    read() {
      return {
        x,
        accepted,
        lag,
        direction,
        corrections,
        lastChange,
        acks,
        resumes,
        pending: inbound.length + outbound.length,
        status: offlineUntil ? 'Disconnected' : now < eventUntil ? event : 'Tracking',
        offline: !!offlineUntil,
      };
    },
  };
}
