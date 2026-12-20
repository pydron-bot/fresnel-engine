import { expect, it, vi, afterEach } from 'vitest';
import { pilotPanel, quickOrigin } from '../../examples/tethered/src/client/quick.ts';

afterEach(() => vi.unstubAllGlobals());

it('isolates pilot keys by server and keeps the original login after first payout', () => {
  const entries = new Map<string, string>();
  const controls: Record<string, { value: string }> = {};
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => entries.get(name),
    setItem: (name: string, data: string) => entries.set(name, data),
  });
  vi.stubGlobal('location', new URL('https://host.example'));
  vi.stubGlobal('document', { getElementById: (id: string) => (controls[id] ??= { value: '' }) });
  const registration = pilotPanel().request()!;
  expect(registration.key).toBeNull();
  const record = { id: 1, callsign: 'Test-001', xp: 0, games: 0, wins: 0, kills: 0, deaths: 0 };
  const login = 'A'.repeat(43);
  registration.receive(record, login);
  registration.receive({ ...record, xp: 60, games: 1 });
  const panel = pilotPanel();
  expect(panel.request()?.key).toEqual(login);
  controls['quick-server'].value = 'wss://other.example';
  expect(panel.request()?.key).toBeNull();
});
it('accepts secure server origins and limits unencrypted previews to loopback or the same tailnet address', () => {
  vi.stubGlobal('location', new URL('http://100.85.23.1:8792'));
  expect(quickOrigin('ws://100.85.23.1:8792/')).toBe('ws://100.85.23.1:8792');
  expect(quickOrigin('wss://host.example/')).toBe('wss://host.example');
  expect(quickOrigin('ws://localhost:8792')).toBe('ws://localhost:8792');
  for (const value of [
    'ws://100.85.23.1',
    'ws://100.85.23.2:8792',
    'ws://public.example',
    'wss://host.example?key',
    'wss://a:b@host.example',
    'wss://host.example/quick',
    'https://host.example',
  ])
    expect(() => quickOrigin(value)).toThrow();
  vi.stubGlobal('location', new URL('https://100.85.23.1:8792'));
  expect(() => quickOrigin('ws://100.85.23.1:8792')).toThrow();
});
