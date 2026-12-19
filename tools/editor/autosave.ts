import type { Project } from '../../src/experimental/project';
import { encodeScene } from '../../src/experimental/scene';

/** Keep a structured clone of local GLB bytes, separate from exported JSON. */
let db: Promise<IDBDatabase> | undefined;
function open() {
  return (db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('fresnel-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }));
}
export async function saveDraft(project: Project, slot = 'latest') {
  const database = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction('drafts', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore('drafts').put(project, slot);
  });
}
export async function loadDraft(slot = 'latest') {
  const database = await open();
  return new Promise<Project | undefined>((resolve, reject) => {
    const req = database.transaction('drafts').objectStore('drafts').get(slot);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      try {
        const value = req.result as Project | undefined;
        if (value) encodeScene(value.scene);
        resolve(value);
      } catch (e) {
        reject(e);
      }
    };
  });
}
