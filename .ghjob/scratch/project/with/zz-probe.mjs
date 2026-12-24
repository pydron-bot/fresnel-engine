import { createServer } from 'node:http';
const { launchGpuBrowser } = await import(process.cwd() + '/scripts/headless-gpu.mjs');
const http = createServer((_, r) => (r.setHeader('content-type', 'text/html'), r.end('<p>hi'))).listen(0, '127.0.0.1');
await new Promise((r) => http.on('listening', r));
const url = `http://127.0.0.1:${http.address().port}/`;
for (const [name, work] of Object.entries({
  nothing: () => 'fine',
  storeAndRead: async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('H', { create: true });
    const db = await new Promise((ok) => { const r = indexedDB.open('x', 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => ok(r.result); });
    await new Promise((ok, no) => { const t = db.transaction('t', 'readwrite'); t.objectStore('t').put({ dir }, 'a'); t.oncomplete = ok; t.onabort = () => no(t.error); });
    const back = await new Promise((ok) => (db.transaction('t').objectStore('t').get('a').onsuccess = (e) => ok(e.target.result)));
    return back.dir.name;
  },
  permission: async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('H', { create: true });
    return dir.requestPermission({ mode: 'readwrite' });
  },
})) {
  for (const persistent of [false]) {
    const b = await launchGpuBrowser();
    b.on('disconnected', () => console.log(name, 'browser gone'));
    try {
      const p = await (await b.newContext()).newPage();
      await p.goto(url);
      console.log(name, await p.evaluate(work));
    } catch (e) { console.log(name, 'FAILED', e.message.split('\n')[0]); }
    await b.close().catch(() => {});
  }
}
http.close();
