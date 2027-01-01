import { expect, it } from 'vitest';
import { buildSite, presets } from '../examples/studio/publish/site';
import { checkDownload, preflight } from '../examples/studio/publish/preflight';
import { writeZip } from '../src/experimental/zipWriter';
import { icon } from '../scripts/studio-player.mjs';

const bytes = (s: string) => new TextEncoder().encode(s).buffer;
const player = {
  script: 'throw Error("do not run")',
  icons: Object.fromEntries([180, 192, 512].map((n) => [n + '.png', icon(n)])),
};
const build = (index = 0, models = {}) =>
  buildSite({ id: 'one', name: 'Example </script>' }, JSON.stringify({ models }), presets[index], player);
for (const [i, p] of presets.entries()) {
  it('checks the actual ' + p.label + ' download without running its script', async () => {
    const { blob, files } = await build(i);
    expect(preflight(files)).toEqual([]);
    expect(await checkDownload(blob, i === 2)).toEqual([]);
  });
}
it.each(['assets/player.js', 'Player.js'])('names the moved script %s', async (path) => {
  const { files } = await build();
  files.set(path, files.get('player.js')!);
  files.delete('player.js');
  expect(preflight(files)[0].advice).toContain(path);
});
it.each(['../player.js', '/player.js', 'https://example.com/engine.js', '%2e%2e/player.js', '%X'])(
  'refuses %s',
  async (path) => {
    const { files } = await build();
    files.set(
      'index.html',
      bytes(new TextDecoder().decode(files.get('index.html')).replace('./player.js', path)),
    );
    expect(preflight(files)[0].advice).toMatch(/relative/);
  },
);
it('diagnoses the wrong upload root and empty scripts', async () => {
  const { files } = await build();
  files.set('player.js', new ArrayBuffer(0));
  expect(preflight(files)[0].advice).toMatch(/empty/);
  files.set('Export/index.html', files.get('index.html')!);
  files.delete('index.html');
  expect(preflight(files)[0].advice).toContain('Export/index.html');
});
it('checks app launch, icons and worker', async () => {
  const { files } = await build(1);
  files.delete('sw.js');
  files.delete('512.png');
  files.set(
    'game.webmanifest',
    bytes(JSON.stringify({ start_url: '/', scope: './', icons: [{ src: './512.png' }] })),
  );
  expect(preflight(files).map((f) => f.path)).toEqual(['sw.js', './game.webmanifest', '512.png']);
});
it('refuses duplicate names, unreadable ZIPs and unplayable pages', async () => {
  const entry: [string, () => Promise<string>] = ['index.html', async () => '<html>'];
  await expect(checkDownload(await writeZip([entry, entry], false), false)).rejects.toThrow(/Duplicate/);
  await expect(checkDownload(new Blob(['bad']), false)).rejects.toThrow();
  expect((await checkDownload(new Blob(['<html>']), true))[0].advice).toMatch(/Publish game/);
});
it('reports embedded GLB and standalone textures by pixel count', async () => {
  const image = Buffer.from(icon(192), 'base64');
  image.writeUInt32BE(4096, 16);
  const json = JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ byteLength: image.length }],
    bufferViews: [{ buffer: 0, byteLength: image.length }],
    images: [{ mimeType: 'image/png', bufferView: 0 }],
  });
  const block = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const size = Math.ceil(image.length / 4) * 4;
  const file = Buffer.alloc(28 + block.length + size);
  [0x46546c67, 2, file.length, block.length, 0x4e4f534a].forEach((n, i) => file.writeUInt32LE(n, i * 4));
  block.copy(file, 20);
  file.writeUInt32LE(size, 20 + block.length);
  file.writeUInt32LE(0x004e4942, 24 + block.length);
  image.copy(file, 28 + block.length);
  const { files } = await build(0, { car: { name: 'Taxi', bytes: file.toString('base64') } });
  files.set('banner.png', Uint8Array.from(image).buffer);
  const findings = preflight(files);
  expect(findings.map((f) => f.path)).toEqual(['banner.png', 'Taxi · image 1']);
  expect(findings.every((f) => f.level === 'warning' && f.advice.includes('4096'))).toBe(true);
});
it('identifies a damaged model', async () => {
  const { files } = await build(0, { car: { name: 'Taxi', bytes: 'bad' } });
  expect(preflight(files)[0]).toMatchObject({ path: 'Taxi', level: 'error' });
});
