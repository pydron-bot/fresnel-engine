/** A server that can't be reached: TETHER says whether it is the server or this device that is offline. */
import { afterEach, expect, it, vi } from 'vitest';
import { connectAuthSession } from '../../examples/tethered/src/client/authSession.ts';

/** A socket that never opens. */
class NoSocket extends EventTarget {
  binaryType = '';
  constructor() {
    super();
    queueMicrotask(() => this.dispatchEvent(new Event('error')));
  }
  close(): void {}
}
afterEach(() => vi.unstubAllGlobals());

const reason = (onLine: boolean): Promise<string> => {
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('WebSocket', NoSocket);
  return new Promise((end) => {
    const nothing = (): void => {};
    connectAuthSession({ url: 'wss://example.com', room: 'a', map: 'yard', name: 'b', role: 0, loadout: 0, status: nothing, start: nothing, roundStart: nothing, lobby: nothing, events: nothing, end });
  });
};

it('names the server when the device is online, and the missing network when it is not', async () => {
  expect(await reason(true)).toBe('Shared server unavailable');
  expect(await reason(false)).toMatch(/offline.*bots/);
});
