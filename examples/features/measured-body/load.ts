import { retryFetch } from '../../../src/index';
import { BodyModel } from './body';

/** Downloads the body, trying again after a break, and says plainly when it cannot be had. */
export async function loadBody(): Promise<BodyModel> {
  retryFetch();
  const answer = await fetch(new URL('./human.body', import.meta.url));
  if (!answer.ok) throw new Error(`The body could not be downloaded (${answer.status}). Load the page again.`);
  return new BodyModel(await answer.arrayBuffer());
}
