import { loadLetters, paint } from './paint';
import type { AdSpec } from '../contract';

const scope = globalThis as unknown as { postMessage(data: unknown, transfer: Transferable[]): void };
const ready = loadLetters();
self.onmessage = async ({ data }: { data: { ad: AdSpec; phone: boolean; id: number } }) => {
  const { id, ad, phone } = data;
  try {
    await ready;
    const image = paint(ad, phone);
    scope.postMessage({ id, image }, [image]);
  } catch (e) {
    scope.postMessage({ id, error: String(e) }, []);
  }
};
