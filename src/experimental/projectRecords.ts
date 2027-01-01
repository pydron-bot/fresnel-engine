/** Internal record layout shared by ordinary saves and retained versions. */
export interface Step {
  /** What was done to the project after this state. */
  label: string;
  at: number;
  /** Checksum of the manifest, which is kept like a document. */
  manifest: string;
}
export interface Head {
  commit: string;
  revision: number;
  at: number;
  manifest: string;
  past: Step[];
  future: Step[];
  /** When it was put in the bin. */
  deleted?: number;
}
export const UNDO_STEPS = 50;
export const headKey = (p: string) => `head:${p}`;
export const textKey = (p: string, hash: string) => `text:${p}:${hash}`;
export const assetKey = (p: string, hash: string) => `asset:${p}:${hash}`;
export const journalKey = (p: string, commit: string) => `journal:${p}:${commit}`;
export const lockName = (p: string) => 'fresnel-project:' + p;
