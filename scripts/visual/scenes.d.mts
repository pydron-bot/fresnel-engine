export interface Shot {
  name: string;
  /** Frames of 1/60 s played before the picture. */
  frames: number;
}
export declare const PAGES: { name: string; path: string; query: string; shots: Shot[] }[];
