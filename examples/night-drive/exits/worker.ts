import { buildSite } from './build';
import type { Plan } from './site';
const scope = globalThis as unknown as { postMessage(data: unknown, transfer: Transferable[]): void };
self.onmessage = ({ data: { id, plan } }: { data: { id: number; plan: Plan } }) => {
  try {
    const packet = buildSite(plan);
    scope.postMessage({ id, packet }, packet.transferables as ArrayBuffer[]);
  } catch (error) {
    scope.postMessage({ id, error: String(error) }, []);
  }
};
