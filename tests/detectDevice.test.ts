import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectDevice } from '../src/core/quality';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const on = (userAgent: string, coarse: boolean, w: number, h: number, platform = '', maxTouchPoints = 0) => {
  const matchMedia = () => ({ matches: coarse });
  vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints });
  vi.stubGlobal('screen', { width: w, height: h });
  vi.stubGlobal('window', { devicePixelRatio: 3, matchMedia });
  vi.stubGlobal('matchMedia', matchMedia);
  const d = detectDevice();
  return [d.isPhone, d.isIPad, d.isIOS];
};
afterEach(() => void vi.unstubAllGlobals());

describe('detectDevice', () => {
  it('takes an iPhone for a phone, also with a mouse or a controller', () => {
    expect(on(IPHONE, true, 393, 852)).toEqual([true, false, true]);
    expect(on(IPHONE, false, 393, 852)).toEqual([true, false, true]);
  });
  it('tells tablets, computers and other phones apart as before', () => {
    expect(on('Mozilla/5.0 (Macintosh)', true, 820, 1180, 'MacIntel', 5)).toEqual([false, true, true]);
    expect(on('Mozilla/5.0 (Macintosh)', false, 1512, 982, 'MacIntel', 0)).toEqual([false, false, false]);
    expect(on('Mozilla/5.0 (Linux; Android 16)', true, 412, 915)).toEqual([true, false, false]);
    expect(on('Mozilla/5.0 (Windows NT 10.0)', true, 1920, 1080)).toEqual([false, false, false]);
  });
});
