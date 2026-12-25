import { merge, compare, inspect, type Snapshot, type Review } from './review';
import { packLibrary, updateLibrary } from './library';
import type { Answers } from './fields';
export type Operation = 'compare' | 'merge' | 'pack' | 'library';
export interface Request {
  operation: Operation;
  items: Snapshot[];
  answers: Answers;
  roots?: string[];
  version?: string;
}
export interface Reply {
  review?: Review;
  error?: string;
  ms: number;
}
const none = { changes: [], questions: [], issues: [], notes: [], left: [] };
async function review({ operation, items: [a, b, c], answers, roots, version }: Request): Promise<Review> {
  if (operation === 'merge') return merge(a, b, c, answers);
  if (operation === 'library') return updateLibrary(a, b, answers);
  if (operation === 'pack')
    return { ...none, result: await packLibrary(a, roots!, version!) };
  return { ...none, changes: compare(a, b), issues: inspect(b), result: b };
}
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const start = performance.now();
  let result: Partial<Reply>;
  try {
    result = { review: await review(data) };
  } catch (e) {
    result = { error: (e as Error).message };
  }
  self.postMessage({ ...result, ms: Math.round(performance.now() - start) });
};
